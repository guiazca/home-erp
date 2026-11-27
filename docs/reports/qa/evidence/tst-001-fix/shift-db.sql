-- Throwaway test database only: moves every clock default by :secs seconds.
select format('alter table %I alter column %I set default now() + make_interval(secs => %s)', table_name, column_name, :'secs')
from information_schema.columns
where table_schema = 'public' and (column_default ilike '%now()%' or column_default ilike '%current_timestamp%')
\gexec
