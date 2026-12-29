P="/d/ANACONDA/Scripts/conda.exe run --no-capture-output -n qgis_dev python -X utf8"
RC="/d/KAO/test/Floods Itapua/crecidas_rios"
date > "$RC/tiempo_v6b_inicio.txt"
cd "$RC/rio_paraguay_completo"
for t in A C B; do $P paso3_simular_v6b.py $t > log_v6b_$t.txt 2>&1 & done
cd "$RC/rio_parana"
$P paso3_simular_v6b.py T2v5b > log_T2v5b.txt 2>&1 &
wait
$P paso3_simular_v6b.py T1v6b > log_T1v6b.txt 2>&1
cd "$RC/rio_paraguay_completo"; $P paso7_union_v6b.py > log_union_v6b.txt 2>&1
cd "$RC/rio_parana"; $P paso7_empalme_confluencia_v6b.py > log_empalme_v6b.txt 2>&1
date >> "$RC/tiempo_v6b_inicio.txt"; echo fin
