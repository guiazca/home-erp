-- Financial audit FIN-022: the unique index of categories does not cover roots ("parentId" NULL),
-- so two roots of one household could share a name. Duplicates that already exist stop the upgrade,
-- named, and nothing is changed: which one to rename is the owner's choice.
DO $$
DECLARE
  duplicates text;
BEGIN
  SELECT string_agg(format('"%s" (%s vezes, agregado "%s" %s)', d."name", d.total, h."name", d."householdId"), '; ')
    INTO duplicates
    FROM (
      SELECT "householdId", "name", count(*) AS total FROM "finance"."categories"
      WHERE "parentId" IS NULL GROUP BY "householdId", "name" HAVING count(*) > 1
    ) d
    JOIN "core"."households" h ON h."id" = d."householdId";
  IF duplicates IS NOT NULL THEN
    RAISE EXCEPTION 'Atualização parada: há categorias principais com o nome repetido: %. Nada foi alterado. Mude o nome das repetidas em finance.categories, marque esta migration com "prisma migrate resolve --rolled-back 20261226121000_category_root_names" e volte a arrancar.', duplicates;
  END IF;
END;
$$;

CREATE UNIQUE INDEX "categories_root_name_key" ON "finance"."categories" ("householdId", "name") WHERE "parentId" IS NULL;
