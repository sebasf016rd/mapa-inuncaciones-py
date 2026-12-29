# Carga río Paraguay y río Paraná con los escenarios hasta récord +4 m (21-dic-2026). En la consola Python de QGIS:
# exec(open(r"D:/KAO/test/Floods Itapua/crecidas_rios/cargar_qgis_hasta4m.py", encoding="utf-8").read())
for _f in [r"D:/KAO/test/Floods Itapua/crecidas_rios/rio_paraguay_completo/cargar_qgis.py", r"D:/KAO/test/Floods Itapua/crecidas_rios/rio_parana/cargar_qgis.py"]:
    exec(open(_f, encoding="utf-8").read())
