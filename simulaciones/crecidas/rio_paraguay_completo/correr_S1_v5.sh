cd "/d/KAO/test/Floods Itapua/crecidas_rios/rio_paraguay_completo"
P="/d/ANACONDA/Scripts/conda.exe run --no-capture-output -n qgis_dev python -X utf8"
for t in norte centro_concepcion_rosario sur; do $P paso5_sentinel1_27dic.py "../rio_paraguay_completo/v5_hasta27dic/$t" > log_S1_27dic_v5_$t.txt 2>&1; done
for t in T1_v5_serie27dic T2_v4_serie27dic; do $P paso5_sentinel1_27dic.py "../rio_parana/$t" > log_S1_27dic_v5_$t.txt 2>&1; done
echo fin
