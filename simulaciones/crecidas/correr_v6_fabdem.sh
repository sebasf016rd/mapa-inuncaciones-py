P="/d/ANACONDA/Scripts/conda.exe run --no-capture-output -n qgis_dev python -X utf8"
RC="/d/KAO/test/Floods Itapua/crecidas_rios"
date > "$RC/tiempo_v6_inicio.txt"
cd "$RC/rio_paraguay_completo"
for t in A C B; do $P paso3_simular_v6.py $t > log_v6_$t.txt 2>&1 & done
cd "$RC/rio_parana"
$P paso3_simular_v6.py T2v5 > log_T2v5.txt 2>&1 &
wait
$P paso3_simular_v6.py T1v6 > log_T1v6.txt 2>&1
cd "$RC/rio_paraguay_completo"; $P paso7_union_v6.py > log_union_v6.txt 2>&1
cd "$RC/rio_parana"; $P paso7_empalme_confluencia_v6.py > log_empalme_v6.txt 2>&1
date >> "$RC/tiempo_v6_inicio.txt"; echo fin
