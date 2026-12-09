-- Suivi 0.7 : le QR code porte le chantier (Num_Affaire) ET la tache.
-- A lancer une fois dans Supabase (SQL Editor). Les taches et passages existants sont gardes
-- (chantier vide pour les anciens QR, qui continuent de marcher).

-- 0.7 : une tache = chantier (Num_Affaire) + numero ; un meme numero peut revenir sur un autre chantier.
-- Les taches d'avant (QR sans chantier) gardent un chantier vide.
alter table public.suivi_taches add column if not exists affaire text not null default '';
alter table public.suivi_taches drop constraint if exists suivi_taches_numero_key;
create unique index if not exists suivi_taches_affaire_numero on public.suivi_taches (affaire, numero);

create or replace function public._suivi_tache_json(p_tache bigint) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'numero', t.numero, 'affaire', t.affaire, 'statut', t.statut, 'nb_colis_prevus', t.nb_colis_prevus,
    'nb_colis_recus', t.nb_colis_recus, 'maj', t.maj,
    'evenements', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', e.id, 'etape', e.etape, 'prenom', e.prenom, 'nb_colis', e.nb_colis,
        'remarque', e.remarque, 'a_photo', e.a_photo, 'vignette', e.vignette, 'cree', e.cree
      ) order by e.cree desc, e.id desc)
      from public.suivi_evenements e where e.tache_id = t.id), '[]'::jsonb))
  from public.suivi_taches t where t.id = p_tache;
$$;

drop function if exists public.suivi_tache(text, text);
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
    return jsonb_build_object('ok', true, 'tache', jsonb_build_object('numero', v_num, 'affaire', v_aff, 'statut', 'nouveau', 'evenements', '[]'::jsonb));
  end if;
  return jsonb_build_object('ok', true, 'tache', public._suivi_tache_json(v_id));
end $$;

drop function if exists public.suivi_enregistrer(text, text, text, text, int, text, text, text);
create or replace function public.suivi_enregistrer(
  p_pin text, p_numero text, p_etape text, p_prenom text,
  p_nb int default null, p_remarque text default null, p_photo text default null, p_vignette text default null,
  p_affaire text default ''
) returns jsonb
language plpgsql security definer set search_path = public as $$
declare e text; v_tache bigint; v_ev bigint; v_num text := trim(coalesce(p_numero, '')); v_aff text := trim(coalesce(p_affaire, ''));
        v_rem text := nullif(trim(coalesce(p_remarque, '')), '');
begin
  e := public._suivi_controle(p_pin);
  if e is not null then return jsonb_build_object('ok', false, 'error', e); end if;
  if v_num = '' or length(v_num) > 60 then return jsonb_build_object('ok', false, 'error', 'Numéro de tâche invalide.'); end if;
  if length(v_aff) > 40 then return jsonb_build_object('ok', false, 'error', 'Numéro de chantier invalide.'); end if;
  if p_etape not in ('pret', 'parti', 'recu') then return jsonb_build_object('ok', false, 'error', 'Étape inconnue.'); end if;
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
  insert into public.suivi_evenements (tache_id, etape, prenom, nb_colis, remarque, a_photo, vignette)
  values (v_tache, p_etape, p_prenom, case when p_etape = 'parti' then null else p_nb end, v_rem,
          p_photo is not null, case when p_photo is not null then p_vignette end)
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
  return jsonb_build_object('ok', true, 'taches', coalesce((
    select jsonb_agg(jsonb_build_object(
      'numero', t.numero, 'affaire', t.affaire, 'statut', t.statut, 'nb_colis_prevus', t.nb_colis_prevus,
      'nb_colis_recus', t.nb_colis_recus, 'maj', t.maj,
      'derniere_etape', d.etape, 'dernier_prenom', d.prenom, 'dernier_passage', d.cree
    ) order by t.maj desc)
    from public.suivi_taches t
    left join lateral (
      select etape, prenom, cree from public.suivi_evenements
       where tache_id = t.id order by cree desc, id desc limit 1
    ) d on true), '[]'::jsonb));
end $$;

-- Droits : seules les fonctions suivi_* sont appelables depuis l'appli
revoke all on function public.suivi_tache(text, text, text),
  public.suivi_enregistrer(text, text, text, text, int, text, text, text, text) from public;
grant execute on function public.suivi_tache(text, text, text),
  public.suivi_enregistrer(text, text, text, text, int, text, text, text, text) to anon, authenticated;
revoke all on function public._suivi_tache_json(bigint) from public, anon, authenticated;
