-- Suivi : donnees fictives pour la demo (chantiers 9101, 9102, 9103), avec zones de stockage (0.9).
-- Relancer le script remet les donnees de demo a zero (les vraies taches ne sont pas touchees).
do $$
declare
  v_t bigint;
  r record;
  d jsonb := '[
    {"a": "9101", "t": "T01", "ev": [["pret", "Marco", 4, "Palettes filmées", "9 days 3 hours", ["Quai A"]], ["parti", "Kevin", null, null, "8 days 6 hours", null], ["recu", "Sandra", 4, "Déchargé à la grue", "8 days 1 hour", null]]},
    {"a": "9101", "t": "T02", "ev": [["pret", "Marco", 3, null, "7 days 2 hours", ["Quai A"]], ["parti", "Kevin", null, null, "6 days 5 hours", null], ["recu", "Sandra", 2, "Manque 1 colis : cornières 40×40", "6 days 1 hour", null]]},
    {"a": "9101", "t": "T03", "ev": [["pret", "Luca", 6, "2 cartons de visserie sur la palette 1", "4 days 4 hours", ["Pyramide"]], ["parti", "Kevin", null, null, "3 days 7 hours", null], ["recu", "Sandra", 6, null, "3 days 2 hours", null]]},
    {"a": "9101", "t": "T04", "ev": [["pret", "Luca", 2, null, "2 days 5 hours", ["Quai B"]], ["parti", "Kevin", null, "Camion de 7 h", "1 day 9 hours", null]]},
    {"a": "9101", "t": "T05", "ev": [["pret", "Marco", 5, null, "5 hours", ["Quai A"]], ["deplace", "Luca", null, "Place libérée sur la pyramide", "2 hours", ["Pyramide"]]]},
    {"a": "9102", "t": "T01", "ev": [["pret", "Luca", 8, "Tôles pliées, manipuler avec soin", "10 days 2 hours", ["Pyramide"]], ["parti", "Kevin", null, null, "9 days 6 hours", null], ["recu", "Pedro", 8, null, "9 days 2 hours", null]]},
    {"a": "9102", "t": "T02", "ev": [["pret", "Marco", 4, null, "5 days 3 hours", ["Quai B"]], ["parti", "Kevin", null, null, "4 days 6 hours", null], ["recu", "Pedro", 3, "Une palette restée à la logistique ?", "4 days 1 hour", null]]},
    {"a": "9102", "t": "T03", "ev": [["pret", "Luca", 3, null, "1 day 4 hours", ["Quai A"]], ["parti", "Kevin", null, null, "3 hours", null]]},
    {"a": "9102", "t": "T04", "ev": [["pret", "Marco", 1, "Colis visserie complémentaire", "2 hours", ["Quai B", "Pyramide"]]]},
    {"a": "9103", "t": "T12", "ev": [["pret", "Luca", 5, null, "6 days 4 hours", ["Pyramide"]], ["parti", "Kevin", null, null, "5 days 7 hours", null], ["recu", "Pedro", 5, "Tout est là", "5 days 2 hours", null]]},
    {"a": "9103", "t": "T13", "ev": [["pret", "Marco", 7, null, "3 days 3 hours", ["Quai A"]], ["parti", "Kevin", null, null, "2 days 6 hours", null], ["recu", "Pedro", 7, null, "2 days 1 hour", null]]},
    {"a": "9103", "t": "T14", "ev": [["pret", "Luca", 2, null, "1 day 2 hours", ["Pyramide"]]]}
  ]';
  t jsonb; e jsonb;
begin
  -- Remise a zero des donnees de demo uniquement (passages et photos suivent par cascade)
  delete from public.suivi_taches where affaire in ('9101', '9102', '9103');
  insert into public.suivi_personnes (prenom) values ('Marco'), ('Luca'), ('Kevin'), ('Sandra'), ('Pedro')
  on conflict (prenom) do update set actif = true;

  for t in select * from jsonb_array_elements(d) loop
    insert into public.suivi_taches (affaire, numero) values (t->>'a', t->>'t') returning id into v_t;
    for e in select * from jsonb_array_elements(t->'ev') loop
      insert into public.suivi_evenements (tache_id, etape, prenom, nb_colis, remarque, cree, zones)
      values (v_t, e->>0, e->>1, (e->>2)::int, e->>3, now() - (e->>4)::interval,
              case when jsonb_typeof(e->5) = 'array' then array(select jsonb_array_elements_text(e->5)) end);
    end loop;
    perform public._suivi_recalculer(v_t);
    -- Date de mise a jour = dernier passage (pour un tri realiste dans la liste)
    update public.suivi_taches set maj = (select max(cree) from public.suivi_evenements where tache_id = v_t) where id = v_t;
  end loop;
end $$;
