-- Suivi (QR code des colis entre la logistique et le chantier) : a coller UNE FOIS dans Supabase (projet outils-hn)
-- > SQL Editor > New query > colle le CONTENU de ce fichier > Run. Relancer le script ne casse rien.
--
-- - Pas de compte : on choisit son prenom et on entre un PIN commun. Le PIN n'est jamais stocke en clair
--   (empreinte sha256 + sel) et il est verifie ici, dans la base, a chaque action.
-- - Les tables suivi_* ne sont lisibles par personne directement (RLS active, aucune politique) :
--   tout passe par les fonctions suivi_*, qui verifient le PIN.
-- - Trop d'essais de PIN faux (30 en 10 minutes) : on bloque 10 minutes.
-- - Les photos (compressees par le telephone) sont gardees dans la table suivi_photos, avec une vignette.
--
-- >>> AVANT DE LANCER : remplace 000000 par le PIN choisi, tout en bas du script (6 chiffres conseilles).

-- ---------- Tables ----------
create table if not exists public.suivi_taches (
  id bigint generated always as identity primary key,
  numero text not null,
  nb_colis_prevus int,
  nb_colis_recus int,
  statut text not null default 'nouveau',
  maj timestamptz not null default now()
);

-- 0.7 : une tache = chantier (Num_Affaire) + numero ; un meme numero peut revenir sur un autre chantier.
-- Les taches d'avant (QR sans chantier) gardent un chantier vide.
alter table public.suivi_taches add column if not exists affaire text not null default '';
alter table public.suivi_taches drop constraint if exists suivi_taches_numero_key;
create unique index if not exists suivi_taches_affaire_numero on public.suivi_taches (affaire, numero);

create table if not exists public.suivi_evenements (
  id bigint generated always as identity primary key,
  tache_id bigint not null references public.suivi_taches(id) on delete cascade,
  etape text not null check (etape in ('pret', 'parti', 'recu')),
  prenom text not null,
  nb_colis int,
  remarque text,
  a_photo boolean not null default false,
  vignette text,
  cree timestamptz not null default now()
);
create index if not exists suivi_evenements_tache on public.suivi_evenements (tache_id, cree);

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

create table if not exists public.suivi_photos (
  evenement_id bigint primary key references public.suivi_evenements(id) on delete cascade,
  data text not null
);

create table if not exists public.suivi_personnes (
  prenom text primary key,
  actif boolean not null default true,
  cree timestamptz not null default now()
);

create table if not exists public.suivi_parametres (
  cle text primary key,
  valeur text not null
);

create table if not exists public.suivi_essais (
  moment timestamptz not null default now()
);

-- Personne ne lit ni n'ecrit directement : uniquement via les fonctions ci-dessous
alter table public.suivi_taches enable row level security;
alter table public.suivi_evenements enable row level security;
alter table public.suivi_photos enable row level security;
alter table public.suivi_zones enable row level security;
alter table public.suivi_personnes enable row level security;
alter table public.suivi_parametres enable row level security;
alter table public.suivi_essais enable row level security;
revoke all on public.suivi_taches, public.suivi_evenements, public.suivi_photos,
  public.suivi_personnes, public.suivi_parametres, public.suivi_essais, public.suivi_zones from anon, authenticated;

-- ---------- Outils internes (non appelables depuis l'appli) ----------

-- Empreinte d'un PIN avec le sel enregistre
create or replace function public._suivi_empreinte(p_pin text) returns text
language sql stable security definer set search_path = public as $$
  select encode(sha256(convert_to((select valeur from public.suivi_parametres where cle = 'sel') || coalesce(p_pin, ''), 'UTF8')), 'hex');
$$;

-- Renvoie null si le PIN est bon (ou si le PIN n'est pas demande), sinon le message d'erreur a afficher
create or replace function public._suivi_controle(p_pin text) returns text
language plpgsql security definer set search_path = public as $$
declare v_attendu text; v_essais int;
begin
  -- Reglage « pin_requis » = 'non' : acces avec le prenom seul (demo)
  if coalesce((select valeur from public.suivi_parametres where cle = 'pin_requis'), 'oui') = 'non' then
    return null;
  end if;
  select count(*) into v_essais from public.suivi_essais where moment > now() - interval '10 minutes';
  if v_essais >= 30 then
    return 'Trop d''essais de code faux. Réessaie dans 10 minutes.';
  end if;
  select valeur into v_attendu from public.suivi_parametres where cle = 'pin';
  if v_attendu is null then
    return 'Le code PIN n''est pas encore défini.';
  end if;
  if public._suivi_empreinte(p_pin) = v_attendu then
    return null;
  end if;
  insert into public.suivi_essais default values;
  delete from public.suivi_essais where moment < now() - interval '1 day';
  return 'Code PIN incorrect.';
end $$;

-- Recalcule le statut d'une tache a partir de ses passages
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

-- Zones de stockage proposees (dans l'ordre)
create or replace function public._suivi_zones_dispo() returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(nom order by ordre, nom), '[]'::jsonb) from public.suivi_zones where actif;
$$;

-- Liste des passages d'une tache (sans les photos en grand)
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

-- ---------- Fonctions appelees par l'appli (toutes verifient le PIN) ----------

-- Verifie le PIN et renvoie la liste des prenoms
create or replace function public.suivi_verifier(p_pin text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare e text;
begin
  e := public._suivi_controle(p_pin);
  if e is not null then return jsonb_build_object('ok', false, 'error', e); end if;
  return jsonb_build_object('ok', true,
    'pin_requis', coalesce((select valeur from public.suivi_parametres where cle = 'pin_requis'), 'oui') <> 'non',
    'personnes', coalesce((select jsonb_agg(prenom order by prenom) from public.suivi_personnes where actif), '[]'::jsonb));
end $$;

-- Une tache et ses passages (tache vide si elle n'a jamais ete scannee)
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
    return jsonb_build_object('ok', true, 'zones_dispo', public._suivi_zones_dispo(),
      'tache', jsonb_build_object('numero', v_num, 'affaire', v_aff, 'statut', 'nouveau', 'evenements', '[]'::jsonb));
  end if;
  return jsonb_build_object('ok', true, 'zones_dispo', public._suivi_zones_dispo(), 'tache', public._suivi_tache_json(v_id));
end $$;

-- Enregistre un passage (cree la tache au premier scan)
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

-- Annule un passage, seulement dans les 5 minutes
create or replace function public.suivi_annuler(p_pin text, p_id bigint) returns jsonb
language plpgsql security definer set search_path = public as $$
declare e text; v_tache bigint;
begin
  e := public._suivi_controle(p_pin);
  if e is not null then return jsonb_build_object('ok', false, 'error', e); end if;
  delete from public.suivi_evenements where id = p_id and cree > now() - interval '5 minutes' returning tache_id into v_tache;
  if v_tache is null then return jsonb_build_object('ok', false, 'error', 'Trop tard : on ne peut annuler que dans les 5 minutes.'); end if;
  perform public._suivi_recalculer(v_tache);
  return jsonb_build_object('ok', true, 'tache', public._suivi_tache_json(v_tache));
end $$;

-- La photo en grand d'un passage
create or replace function public.suivi_photo(p_pin text, p_id bigint) returns jsonb
language plpgsql security definer set search_path = public as $$
declare e text; v_data text;
begin
  e := public._suivi_controle(p_pin);
  if e is not null then return jsonb_build_object('ok', false, 'error', e); end if;
  select data into v_data from public.suivi_photos where evenement_id = p_id;
  if v_data is null then return jsonb_build_object('ok', false, 'error', 'Photo introuvable.'); end if;
  return jsonb_build_object('ok', true, 'data', v_data);
end $$;

-- Toutes les taches avec leur dernier passage (page « Toutes les tâches »)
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

-- Ajoute ou retire un prenom de la liste
create or replace function public.suivi_personne(p_pin text, p_action text, p_prenom text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare e text; v_p text := trim(coalesce(p_prenom, ''));
begin
  e := public._suivi_controle(p_pin);
  if e is not null then return jsonb_build_object('ok', false, 'error', e); end if;
  if v_p = '' or length(v_p) > 40 then return jsonb_build_object('ok', false, 'error', 'Prénom invalide.'); end if;
  if p_action = 'ajouter' then
    insert into public.suivi_personnes (prenom) values (v_p) on conflict (prenom) do update set actif = true;
  elsif p_action = 'retirer' then
    -- Le prenom reste dans l'historique des passages, il disparait seulement de la liste
    update public.suivi_personnes set actif = false where prenom = v_p;
  else
    return jsonb_build_object('ok', false, 'error', 'Action inconnue.');
  end if;
  return jsonb_build_object('ok', true, 'personnes', coalesce(
    (select jsonb_agg(prenom order by prenom) from public.suivi_personnes where actif), '[]'::jsonb));
end $$;

-- ---------- Droits ----------
revoke all on function public._suivi_empreinte(text), public._suivi_controle(text),
  public._suivi_recalculer(bigint), public._suivi_tache_json(bigint), public._suivi_zones_dispo() from public, anon, authenticated;
revoke all on function public.suivi_verifier(text), public.suivi_tache(text, text, text),
  public.suivi_enregistrer(text, text, text, text, int, text, text, text, text, text[]), public.suivi_annuler(text, bigint),
  public.suivi_photo(text, bigint), public.suivi_liste(text), public.suivi_personne(text, text, text) from public;
grant execute on function public.suivi_verifier(text), public.suivi_tache(text, text, text),
  public.suivi_enregistrer(text, text, text, text, int, text, text, text, text, text[]), public.suivi_annuler(text, bigint),
  public.suivi_photo(text, bigint), public.suivi_liste(text), public.suivi_personne(text, text, text) to anon, authenticated;

-- ---------- PIN de depart ----------
-- Remplace 000000 par ton PIN (garde les guillemets simples). Relancer le script change le PIN.
insert into public.suivi_parametres (cle, valeur) values ('sel', encode(sha256(convert_to(gen_random_uuid()::text, 'UTF8')), 'hex'))
on conflict (cle) do nothing;
insert into public.suivi_parametres (cle, valeur) values ('pin', public._suivi_empreinte('000000'))
on conflict (cle) do update set valeur = excluded.valeur;

-- PIN demande ou non : 'non' = prenom seul (demo). Pour remettre le code : update ... set valeur = 'oui'.
insert into public.suivi_parametres (cle, valeur) values ('pin_requis', 'non')
on conflict (cle) do nothing;

-- Un premier prenom pour pouvoir entrer (les autres s'ajoutent dans l'appli)
insert into public.suivi_personnes (prenom) values ('Hugo') on conflict (prenom) do nothing;
