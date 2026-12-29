# Río Paraná (T1 aguas abajo de Yacyretá, T2 aguas abajo de Itaipú; 25 km por lado, hasta récord +4 m (v4: +2,5…+4 m)). En la consola Python de QGIS:
# exec(open(r"D:/KAO/test/Floods Itapua/crecidas_rios/rio_parana/cargar_qgis.py", encoding="utf-8").read())
import os, glob
from qgis.core import (QgsProject, QgsRasterLayer, QgsVectorLayer, QgsColorRampShader, QgsRasterShader,
                       QgsSingleBandPseudoColorRenderer, QgsPalettedRasterRenderer)
from qgis.PyQt.QtGui import QColor
RC = r"D:/KAO/test/Floods Itapua/crecidas_rios"
P = QgsProject.instance(); root = P.layerTreeRoot()
G = root.findGroup("Río Paraná") or root.insertGroup(0, "Río Paraná")
def prof(fn, nombre, grupo, visible, arriba=False):
    l = QgsRasterLayer(fn, nombre)
    if not l.isValid(): print("no se pudo", fn); return
    sh = QgsColorRampShader(0, 3); sh.setColorRampType(QgsColorRampShader.Interpolated)
    sh.setColorRampItemList([QgsColorRampShader.ColorRampItem(0.0, QColor("#bfe9ff"), "0 m"), QgsColorRampShader.ColorRampItem(1.0, QColor("#5bb4f0"), "1 m"),
                             QgsColorRampShader.ColorRampItem(2.0, QColor("#1f6fd1"), "2 m"), QgsColorRampShader.ColorRampItem(3.0, QColor("#0b2f8a"), "3+ m")])
    rs = QgsRasterShader(); rs.setRasterShaderFunction(sh)
    r = QgsSingleBandPseudoColorRenderer(l.dataProvider(), 1, rs); r.setClassificationMin(0); r.setClassificationMax(3)
    l.setRenderer(r); l.renderer().setOpacity(0.6); P.addMapLayer(l, False); (grupo.insertLayer(0, l) if arriba else grupo.addLayer(l)).setItemVisibilityChecked(visible)
def paleta(fn, nombre, grupo, clases, visible=False):
    if not os.path.exists(fn): return
    l = QgsRasterLayer(fn, nombre)
    l.setRenderer(QgsPalettedRasterRenderer(l.dataProvider(), 1, [QgsPalettedRasterRenderer.Class(v, QColor(c), t) for v, c, t in clases]))
    l.renderer().setOpacity(0.6); P.addMapLayer(l, False); grupo.addLayer(l).setItemVisibilityChecked(visible)
for capa in ["reglas", "eje_T1", "eje_T2"]:
    v = QgsVectorLayer(RC + f"/rio_parana/01_ejes/ejes_rio_parana.gpkg|layername={capa}", capa + " río Paraná", "ogr")
    v.setOpacity(0.8); P.addMapLayer(v, False); G.addLayer(v)
ESC = [("record_mas_2m", "récord +2 m"), ("record_mas_1p5m", "récord +1,5 m"), ("record_mas_1m", "récord +1 m"),
       ("record_mas_0p5m", "récord +0,5 m"), ("record", "récord histórico"), ("serie_2026-12-19", "19-dic (actual)")]
# v4 (21-dic-2026): escenarios récord +2,5…+4 m (área de cálculo ampliada) en el mismo grupo que la versión vigente; sólo +4 m encendido
ESC4 = [("record_mas_4m", "récord +4 m"), ("record_mas_3p5m", "récord +3,5 m"), ("record_mas_3m", "récord +3 m"), ("record_mas_2p5m", "récord +2,5 m")]
NUEVO = {"rio_parana/T1_yacyreta_confluencia_v3": "rio_parana/T1_v4_hasta4m", "rio_parana/T2_itaipu_itacua_v2": "rio_parana/T2_v3_hasta4m", "rio_parana/union_confluencia_v3": "rio_parana/union_confluencia_v4"}
for carpeta, nombre in [("rio_parana/T1_yacyreta_confluencia_v3", "T1 v3 (ceros ICESat-2, empalme con Paraguay v3) Yacyretá – confluencia"),
                        ("rio_parana/T1_yacyreta_confluencia_v2", "T1 v2 (reemplazado por v3, mismas áreas)"),
                        ("rio_parana/T1_yacyreta_confluencia", "T1 v1 (ceros SWOT+DEM, reemplazado) Yacyretá – confluencia"), ("rio_parana/T2_itaipu_itacua_v2", "T2 v2 (SWOT + ICESat-2) Itaipú – Itacuá"), ("rio_parana/T2_itaipu_itacua", "T2 v1 (solo SWOT, reemplazado) Itaipú – Itacuá"),
                        ("rio_parana/union_confluencia_v3", "Confluencia v3: máximo Paraná T1 v2 + Paraguay sur v3"),
                        ("rio_parana/union_confluencia_v2", "Confluencia v2 (reemplazado): Paraná T1 v2 + Paraguay sur v2"),
                        ("rio_parana/union_confluencia", "Confluencia v1: máximo Paraná T1 + Paraguay sur")]:
    B = RC + "/" + carpeta
    if not os.path.isdir(B + "/profundidad"): continue
    g = G.findGroup(nombre) or G.addGroup(nombre)
    union = carpeta.endswith(("T1_yacyreta_confluencia_v3", "T2_itaipu_itacua_v2"))
    for clave, et in ESC:
        prof(f"{B}/profundidad/prof_{clave}.tif", f"{et}", g, union and clave == "serie_2026-12-19")
    N4 = RC + "/" + NUEVO.get(carpeta, "-")
    if os.path.isdir(N4 + "/profundidad"):
        for clave, et in reversed(ESC4):
            prof(f"{N4}/profundidad/prof_{clave}.tif", et + " (v4, hasta 100 km)", g, union and clave == "record_mas_4m", arriba=True)
        paleta(N4 + "/area_calculo.tif", "área de cálculo hasta récord +4 m", g, [(1, "#9e9e9e", "área de cálculo +4 m")])
    gs = g.findGroup("serie diaria 1–18 dic") or g.addGroup("serie diaria 1–18 dic")
    for fn in sorted(glob.glob(B + "/profundidad/prof_serie_*.tif"), reverse=True)[1:]:
        prof(fn, "prof. " + os.path.basename(fn)[11:21], gs, False)
    gs.setExpanded(False)
    paleta(B + "/area_calculo.tif", "área de cálculo", g, [(1, "#bdbdbd", "área de cálculo")])
    paleta(B + "/agua_permanente.tif", "agua permanente (JRC ≥50 %)", g, [(1, "#2b83ba", "agua permanente")])
    for fn in glob.glob(B + "/sentinel1/comparacion_dic*_VH20_*.tif"):
        paleta(fn, "modelo vs Sentinel-1 VH<−20 dB " + os.path.basename(fn)[12:17], g, [(2, "#2c7bb6", "ambos"), (3, "#fdae61", "solo modelo"), (4, "#d7191c", "solo radar")])
    g.setExpanded(union); g.setItemVisibilityChecked(union)
print("Listo: río Paraná cargado (semitransparente).")
