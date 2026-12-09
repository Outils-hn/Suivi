-- Suivi 0.6 : acces avec le prenom seul (sans code PIN) pour la demo.
-- A lancer une fois dans Supabase (SQL Editor). Ne touche ni aux taches ni aux passages.
-- Pour remettre le code plus tard :
--   update public.suivi_parametres set valeur = 'oui' where cle = 'pin_requis';

insert into public.suivi_parametres (cle, valeur) values ('pin_requis', 'non')
on conflict (cle) do update set valeur = 'non';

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

-- Les droits restent ceux d'avant (fonctions internes non appelables depuis l'appli)
revoke all on function public._suivi_controle(text) from public, anon, authenticated;
