-- Suivi 0.9 : zones de stockage a la logistique (Pyramide, Quai A, Quai B).
-- A lancer une fois dans Supabase (SQL Editor). Taches et passages existants conserves.
-- Zones modifiables plus tard, par exemple :
--   insert into public.suivi_zones (nom, ordre) values ('Rack 4', 4);
--   update public.suivi_zones set actif = false where nom = 'Quai B';

-- 0.9 : zones de stockage a la logistique (liste modifiable) + zone(s) enregistree(s) a chaque passage.
-- Etape « deplace » : la tache a change de zone (sans changer d'etat).
create table if not exists public.suivi_zones (
  nom text primary key,
  ordre int not null default 0,
  actif boolean not null default true
);
insert into public.suivi_zones (nom, ordre) values ('Pyramide', 1), ('Quai A', 2), ('Quai B', 3)
on conflict (nom) do nothing;
alter table public.suivi_evenements add column if not exists zones text[];
alter table public.suivi_taches add column if not exists zones text[];
alter table public.suivi_evenements drop constraint if exists suivi_evenements_etape_check;
alter table public.suivi_evenements add constraint suivi_evenements_etape_check
  check (etape in ('pret', 'deplace', 'parti', 'recu'));
alter table public.suivi_zones enable row level security;
revoke all on table public.suivi_zones from anon, authenticated;

create or replace function public._suivi_recalculer(p_tache bigint) returns void
language plpgsql security definer set search_path = public as $$
declare v_derniere text; v_prevus int; v_recus int; v_statut text; v_zones text[];
begin
  -- Un deplacement ne change pas l'etat : on regarde le dernier passage qui n'est pas un deplacement
  select etape into v_derniere from public.suivi_evenements where tache_id = p_tache and etape <> 'deplace' order by cree desc, id desc limit 1;
  select nb_colis into v_prevus from public.suivi_evenements where tache_id = p_tache and etape = 'pret' order by cree desc, id desc limit 1;
  select nb_colis into v_recus from public.suivi_evenements where tache_id = p_tache and etape = 'recu' order by cree desc, id desc limit 1;
  v_statut := case
    when v_derniere is null then 'nouveau'
    when v_derniere = 'pret' then 'pret'
    when v_derniere = 'parti' then 'parti'
    when v_recus is not null and v_prevus is not null and v_recus < v_prevus then 'incomplet'
    else 'recu'
  end;
  -- Zone actuelle : seulement tant que la tache est stockee (pas encore partie)
  if v_statut = 'pret' then
    select zones into v_zones from public.suivi_evenements
     where tache_id = p_tache and etape in ('pret', 'deplace') order by cree desc, id desc limit 1;
  end if;
  update public.suivi_taches
     set statut = v_statut, nb_colis_prevus = v_prevus, zones = v_zones,
         nb_colis_recus = case when v_derniere = 'recu' then v_recus else null end, maj = now()
   where id = p_tache;
end $$;

create or replace function public._suivi_zones_dispo() returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(nom order by ordre, nom), '[]'::jsonb) from public.suivi_zones where actif;
$$;

create or replace function public._suivi_tache_json(p_tache bigint) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'numero', t.numero, 'affaire', t.affaire, 'statut', t.statut, 'nb_colis_prevus', t.nb_colis_prevus,
    'nb_colis_recus', t.nb_colis_recus, 'maj', t.maj, 'zones', to_jsonb(t.zones),
    'evenements', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', e.id, 'etape', e.etape, 'prenom', e.prenom, 'nb_colis', e.nb_colis,
        'remarque', e.remarque, 'a_photo', e.a_photo, 'vignette', e.vignette, 'cree', e.cree,
        'zones', to_jsonb(e.zones)
      ) order by e.cree desc, e.id desc)
      from public.suivi_evenements e where e.tache_id = t.id), '[]'::jsonb))
  from public.suivi_taches t where t.id = p_tache;
$$;

create or replace function public.suivi_tache(p_pin text, p_numero text, p_affaire text default '') returns jsonb
language plpgsql security definer set search_path = public as $$
declare e text; v_id bigint; v_num text := trim(coalesce(p_numero, '')); v_aff text := trim(coalesce(p_affaire, ''));
begin
  e := public._suivi_controle(p_pin);
  if e is not null then return jsonb_build_object('ok', false, 'error', e); end if;
  if v_num = '' or length(v_num) > 60 then return jsonb_build_object('ok', false, 'error', 'Numéro de tâche invalide.'); end if;
  if length(v_aff) > 40 then return jsonb_build_object('ok', false, 'error', 'Numéro de chantier invalide.'); end if;
  select id into v_id from public.suivi_taches where affaire = v_aff and numero = v_num;
  if v_id is null then
    return jsonb_build_object('ok', true, 'zones_dispo', public._suivi_zones_dispo(),
      'tache', jsonb_build_object('numero', v_num, 'affaire', v_aff, 'statut', 'nouveau', 'evenements', '[]'::jsonb));
  end if;
  return jsonb_build_object('ok', true, 'zones_dispo', public._suivi_zones_dispo(), 'tache', public._suivi_tache_json(v_id));
end $$;

drop function if exists public.suivi_enregistrer(text, text, text, text, int, text, text, text);
drop function if exists public.suivi_enregistrer(text, text, text, text, int, text, text, text, text);
create or replace function public.suivi_enregistrer(
  p_pin text, p_numero text, p_etape text, p_prenom text,
  p_nb int default null, p_remarque text default null, p_photo text default null, p_vignette text default null,
  p_affaire text default '', p_zones text[] default null
) returns jsonb
language plpgsql security definer set search_path = public as $$
declare e text; v_tache bigint; v_ev bigint; v_num text := trim(coalesce(p_numero, '')); v_aff text := trim(coalesce(p_affaire, ''));
        v_rem text := nullif(trim(coalesce(p_remarque, '')), ''); v_zones text[]; v_statut text;
begin
  e := public._suivi_controle(p_pin);
  if e is not null then return jsonb_build_object('ok', false, 'error', e); end if;
  if v_num = '' or length(v_num) > 60 then return jsonb_build_object('ok', false, 'error', 'Numéro de tâche invalide.'); end if;
  if length(v_aff) > 40 then return jsonb_build_object('ok', false, 'error', 'Numéro de chantier invalide.'); end if;
  if p_etape not in ('pret', 'deplace', 'parti', 'recu') then return jsonb_build_object('ok', false, 'error', 'Étape inconnue.'); end if;
  -- Zone(s) de stockage : obligatoires pour « Colisé · stocké » et « Déplacée », et connues de la liste
  if p_etape in ('pret', 'deplace') then
    select array_agg(distinct z) into v_zones from unnest(coalesce(p_zones, '{}'::text[])) z where trim(z) <> '';
    if v_zones is null then return jsonb_build_object('ok', false, 'error', 'Choisis la zone de stockage.'); end if;
    if cardinality(v_zones) > 10 or exists (select 1 from unnest(v_zones) z where z not in (select nom from public.suivi_zones where actif)) then
      return jsonb_build_object('ok', false, 'error', 'Zone de stockage inconnue : recharge la page.');
    end if;
  end if;
  if p_etape = 'deplace' then
    select statut into v_statut from public.suivi_taches where affaire = v_aff and numero = v_num;
    if coalesce(v_statut, '') <> 'pret' then
      return jsonb_build_object('ok', false, 'error', 'Seule une tâche stockée (pas encore partie) peut changer de zone.');
    end if;
  end if;
  if not exists (select 1 from public.suivi_personnes where prenom = p_prenom and actif) then
    return jsonb_build_object('ok', false, 'error', 'Prénom inconnu : choisis-le à nouveau.');
  end if;
  if p_etape in ('pret', 'recu') and (p_nb is null or p_nb < 0 or p_nb > 999) then
    return jsonb_build_object('ok', false, 'error', 'Nombre de colis invalide.');
  end if;
  if v_rem is not null and length(v_rem) > 300 then return jsonb_build_object('ok', false, 'error', 'Remarque trop longue (300 caractères max).'); end if;
  if p_photo is not null and (length(p_photo) > 1500000 or p_photo not like 'data:image/jpeg;base64,%') then
    return jsonb_build_object('ok', false, 'error', 'Photo refusée (trop lourde ou format inconnu).');
  end if;
  if p_vignette is not null and (length(p_vignette) > 60000 or p_vignette not like 'data:image/jpeg;base64,%') then
    return jsonb_build_object('ok', false, 'error', 'Vignette refusée.');
  end if;

  insert into public.suivi_taches (affaire, numero) values (v_aff, v_num) on conflict (affaire, numero) do nothing;
  select id into v_tache from public.suivi_taches where affaire = v_aff and numero = v_num;
  insert into public.suivi_evenements (tache_id, etape, prenom, nb_colis, remarque, a_photo, vignette, zones)
  values (v_tache, p_etape, p_prenom, case when p_etape in ('parti', 'deplace') then null else p_nb end, v_rem,
          p_photo is not null, case when p_photo is not null then p_vignette end, v_zones)
  returning id into v_ev;
  if p_photo is not null then
    insert into public.suivi_photos (evenement_id, data) values (v_ev, p_photo);
  end if;
  perform public._suivi_recalculer(v_tache);
  return jsonb_build_object('ok', true, 'id', v_ev, 'tache', public._suivi_tache_json(v_tache));
end $$;

create or replace function public.suivi_liste(p_pin text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare e text;
begin
  e := public._suivi_controle(p_pin);
  if e is not null then return jsonb_build_object('ok', false, 'error', e); end if;
  return jsonb_build_object('ok', true, 'zones_dispo', public._suivi_zones_dispo(), 'taches', coalesce((
    select jsonb_agg(jsonb_build_object(
      'numero', t.numero, 'affaire', t.affaire, 'statut', t.statut, 'nb_colis_prevus', t.nb_colis_prevus,
      'nb_colis_recus', t.nb_colis_recus, 'maj', t.maj, 'zones', to_jsonb(t.zones),
      'derniere_etape', d.etape, 'dernier_prenom', d.prenom, 'dernier_passage', d.cree
    ) order by t.maj desc)
    from public.suivi_taches t
    left join lateral (
      select etape, prenom, cree from public.suivi_evenements
       where tache_id = t.id order by cree desc, id desc limit 1
    ) d on true), '[]'::jsonb));
end $$;

-- Droits : seules les fonctions suivi_* sont appelables depuis l'appli
revoke all on function public._suivi_recalculer(bigint), public._suivi_tache_json(bigint),
  public._suivi_zones_dispo() from public, anon, authenticated;
revoke all on function public.suivi_enregistrer(text, text, text, text, int, text, text, text, text, text[]) from public;
grant execute on function public.suivi_enregistrer(text, text, text, text, int, text, text, text, text, text[]) to anon, authenticated;
