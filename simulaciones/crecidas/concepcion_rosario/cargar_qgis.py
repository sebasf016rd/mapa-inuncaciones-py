# Cargar en QGIS (consola Python):
# exec(open(r"D:/KAO/test/Floods Itapua/crecidas_rios/concepcion_rosario/cargar_qgis.py", encoding="utf-8").read())
import os, glob
from qgis.core import (QgsProject, QgsRasterLayer, QgsVectorLayer, QgsColorRampShader, QgsRasterShader,
                       QgsSingleBandPseudoColorRenderer, QgsPalettedRasterRenderer)
from qgis.PyQt.QtGui import QColor
B = r"D:/KAO/test/Floods Itapua/crecidas_rios/concepcion_rosario"
P = QgsProject.instance(); root = P.layerTreeRoot()
g = root.findGroup("Crecida Paraguay Concepción–Rosario") or root.insertGroup(0, "Crecida Paraguay Concepción–Rosario")

def prof(fn, nombre, grupo, visible=True):
    l = QgsRasterLayer(fn, nombre)
    if not l.isValid(): print("no se pudo", fn); return
    sh = QgsColorRampShader(0, 3); sh.setColorRampType(QgsColorRampShader.Interpolated); sh.setClip(False)
    sh.setColorRampItemList([QgsColorRampShader.ColorRampItem(0.0, QColor("#bfe9ff"), "0 m"),
                             QgsColorRampShader.ColorRampItem(1.0, QColor("#5bb4f0"), "1 m"),
                             QgsColorRampShader.ColorRampItem(2.0, QColor("#1f6fd1"), "2 m"),
                             QgsColorRampShader.ColorRampItem(3.0, QColor("#0b2f8a"), "3+ m")])
    rs = QgsRasterShader(); rs.setRasterShaderFunction(sh)
    r = QgsSingleBandPseudoColorRenderer(l.dataProvider(), 1, rs); r.setClassificationMin(0); r.setClassificationMax(3)
    l.setRenderer(r); l.renderer().setOpacity(0.6)
    P.addMapLayer(l, False); n = grupo.addLayer(l); n.setItemVisibilityChecked(visible); return l

def paleta(fn, nombre, grupo, clases, visible=False):
    l = QgsRasterLayer(fn, nombre)
    if not l.isValid(): print("no se pudo", fn); return
    l.setRenderer(QgsPalettedRasterRenderer(l.dataProvider(), 1,
        [QgsPalettedRasterRenderer.Class(v, QColor(c), t) for v, c, t in clases]))
    l.renderer().setOpacity(0.6); P.addMapLayer(l, False); n = grupo.addLayer(l); n.setItemVisibilityChecked(visible)

# vectores (80 %)
for capa in ["estaciones", "eje", "franja_35km"]:
    v = QgsVectorLayer(B + f"/01_eje_franja_dem/01_eje_rio_paraguay.gpkg|layername={capa}", capa, "ogr")
    if capa == "franja_35km":
        sym = v.renderer().symbol(); sym.setColor(QColor(0, 0, 0, 0)); sym.symbolLayer(0).setStrokeColor(QColor("#555555"))
    v.setOpacity(0.8); P.addMapLayer(v, False); g.addLayer(v)

ge = g.findGroup("Escenarios") or g.addGroup("Escenarios")
prof(B + "/04_escenarios/profundidad/prof_record_mas_1m.tif", "Profundidad récord +1 m", ge, False)
prof(B + "/04_escenarios/profundidad/prof_record_mas_0p5m.tif", "Profundidad récord +0,5 m", ge, False)
prof(B + "/04_escenarios/profundidad/prof_record_actual_19dic.tif", "Profundidad récord actual 19-dic", ge, True)

# v2: oriental 15 km, Chaco 50 km, sin tapas en los extremos, terreno <= récord+1 m + 5 m
g2 = g.findGroup("v2 franja asimétrica") or g.insertGroup(0, "v2 franja asimétrica")
paleta(B + "/01_eje_franja_dem_v2/03_area_calculo_v2.tif", "Área de cálculo v2", g2, [(1, "#bdbdbd", "área de cálculo")])
for fn_, nom_, vis_ in [("prof_record_mas_1m", "v2 Profundidad récord +1 m", False), ("prof_record_mas_0p5m", "v2 Profundidad récord +0,5 m", False),
                        ("prof_record_actual_19dic", "v2 Profundidad récord actual 19-dic", True)]:
    prof(B + f"/04_escenarios_v2/profundidad/{fn_}.tif", nom_, g2, vis_)
g2s = g2.findGroup("v2 Serie diaria 1–19 dic") or g2.addGroup("v2 Serie diaria 1–19 dic")
for fn in sorted(glob.glob(B + "/04_escenarios_v2/profundidad/prof_serie_*.tif"), reverse=True):
    prof(fn, "v2 Prof. " + os.path.basename(fn)[11:21], g2s, False)
g2s.setExpanded(False)
for fn_, nom_ in [("01_v2_vs_S1_VH20_19dic_1seco_2ambos_3solo_modelo_4solo_radar.tif", "v2 vs Sentinel-1 VH<−20 dB 19-dic"),
                  ("02_v2_vs_S1_VH18_19dic_1seco_2ambos_3solo_modelo_4solo_radar.tif", "v2 vs Sentinel-1 VH<−18 dB 19-dic")]:
    if os.path.exists(B + "/05_comparacion_satelite_v2/" + fn_):
        paleta(B + "/05_comparacion_satelite_v2/" + fn_, nom_, g2,
               [(2, "#2c7bb6", "ambos"), (3, "#fdae61", "solo modelo"), (4, "#d7191c", "solo radar")])
print("Video v2: " + B + "/06_video_v2/crecida_concepcion_rosario_v2.mp4")
for _n in g.children():
    if _n.name() == "Escenarios": _n.setItemVisibilityChecked(False)  # v1 apagada por defecto

gs = g.findGroup("Serie diaria 1–19 dic") or g.addGroup("Serie diaria 1–19 dic")
for fn in sorted(glob.glob(B + "/04_escenarios/profundidad/prof_serie_*.tif"), reverse=True):
    prof(fn, "Prof. " + os.path.basename(fn)[11:21], gs, False)
gs.setExpanded(False)

gc = g.findGroup("Comparación satélite") or g.addGroup("Comparación satélite")
paleta(B + "/03_superficie_inundacion/02_agua_permanente_JRC_occ50.tif", "Agua permanente (JRC ≥50 %)", gc, [(1, "#2b83ba", "agua permanente")])
f1 = B + "/05_comparacion_satelite/01_agua_sentinel1_VV_menos18dB.tif"
if os.path.exists(f1):
    paleta(f1, "Agua Sentinel-1 (VV < −18 dB)", gc, [(1, "#e6550d", "agua observada")])
for fn in sorted(glob.glob(B + "/05_comparacion_satelite/03_comparacion_dic*.tif")):
    paleta(fn, "Modelo vs Sentinel-1 " + os.path.basename(fn)[15:20], gc,
           [(2, "#2c7bb6", "ambos"), (3, "#fdae61", "solo modelo"), (4, "#d7191c", "solo satélite")])
f13 = B + "/05_comparacion_satelite/13_comparacion_19dic_VH18_1seco_2ambos_3solo_modelo_4solo_satelite.tif"
if os.path.exists(f13):
    paleta(f13, "Modelo vs Sentinel-1 VH<−18 dB 19-dic", gc,
           [(2, "#2c7bb6", "ambos"), (3, "#fdae61", "solo modelo"), (4, "#d7191c", "solo satélite")])
print("Listo: capas de la crecida Concepción–Rosario cargadas (semitransparentes).")
