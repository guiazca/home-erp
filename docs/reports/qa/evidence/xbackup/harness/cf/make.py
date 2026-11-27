# Builds the counterfactual copies of backup.sh (experiment only, never applied to the repository).
import sys, pathlib
root = pathlib.Path(sys.argv[1])
SNAP = r'''echo "[backup] base de dados (pg_dump -Fc) + contagens no MESMO snapshot [CONTRAFACTUAL]"
coproc SNAP { psql -X -q -At -F' ' -v ON_ERROR_STOP=1; }
SNAP_IN=${SNAP[1]}; SNAP_PID_=$SNAP_PID
echo "BEGIN ISOLATION LEVEL REPEATABLE READ; SELECT pg_export_snapshot();" >&"$SNAP_IN"
read -r SID <&"${SNAP[0]}"
pg_dump -Fc --no-owner --snapshot="$SID" > "$TMP/db.dump"
printf '\\o %s\n%s;\n\\o\nCOMMIT;\n\\q\n' "$TMP/counts.txt" "$(echo "$COUNT_SQL" | tr '\n' ' ')" >&"$SNAP_IN"
wait "$SNAP_PID_"
'''
FILES = 'echo "[backup] ficheiros importados"\nfiles_pack "$TMP/files.tar.gz"\n\n'
ORIG = 'echo "[backup] base de dados (pg_dump -Fc)"\ndb_dump > "$TMP/db.dump"\n\necho "[backup] contagens de referência"\ndb_counts > "$TMP/counts.txt"\n'
for name, swap in (('snapshot', False), ('snapshot-order', True)):
    p = root / name / 'scripts' / 'backup.sh'
    s = p.read_text()
    assert FILES in s and ORIG in s
    s = s.replace(ORIG, SNAP)
    if swap:
        s = s.replace(FILES, '').replace(SNAP, SNAP + '\n' + FILES.rstrip('\n') + '\n')
    p.write_text(s)
