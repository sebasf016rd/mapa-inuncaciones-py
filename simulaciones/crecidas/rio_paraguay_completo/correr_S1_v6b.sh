cd "/d/KAO/test/Floods Itapua/crecidas_rios/rio_paraguay_completo"
P="/d/ANACONDA/Scripts/conda.exe run --no-capture-output -n qgis_dev python -X utf8"
PYW=/d/ANACONDA/envs/crecidas_web/python.exe
for par in "v5_hasta27dic/norte v6b_hibrida/norte" "v5_hasta27dic/centro_concepcion_rosario v6b_hibrida/centro_concepcion_rosario" "v5_hasta27dic/sur v6b_hibrida/sur" "../rio_parana/T1_v5_serie27dic ../rio_parana/T1_v6b_hibrida" "../rio_parana/T2_v4_serie27dic ../rio_parana/T2_v5b_hibrida"; do
  set -- $par; n=$(basename $2)
  if $PYW -c "
from osgeo import gdal;import sys;a=gdal.Open(sys.argv[1]+'/area_calculo.tif');b=gdal.Open(sys.argv[2]+'/area_calculo.tif')
sys.exit(0 if (a.GetGeoTransform()==b.GetGeoTransform() and a.RasterXSize==b.RasterXSize and a.RasterYSize==b.RasterYSize) else 1)" $1 $2; then
    mkdir -p $2/sentinel1_27dic; cp $1/sentinel1_27dic/VH_dB.tif $1/sentinel1_27dic/dia_pasada.tif $2/sentinel1_27dic/; $P paso5_sentinel1_27dic.py $2 --reusar > log_S1_27dic_v6b_$n.txt 2>&1
  else $P paso5_sentinel1_27dic.py $2 > log_S1_27dic_v6b_$n.txt 2>&1; fi
done; echo fin
