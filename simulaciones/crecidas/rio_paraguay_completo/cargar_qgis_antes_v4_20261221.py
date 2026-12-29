# Río Paraguay completo (v2, 25 km por lado, hasta récord +2 m). En la consola Python de QGIS:
# exec(open(r"D:/KAO/test/Floods Itapua/crecidas_rios/rio_paraguay_completo/cargar_qgis.py", encoding="utf-8").read())
import os, glob
from qgis.core import (QgsProject, QgsRasterLayer, QgsVectorLayer, QgsColorRampShader, QgsRasterShader,
                       QgsSingleBandPseudoColorRenderer, QgsPalettedRasterRenderer)
from qgis.PyQt.QtGui import QColor
RC = r"D:/KAO/test/Floods Itapua/crecidas_rios"
P = QgsProject.instance(); root = P.layerTreeRoot()
G = root.findGroup("Río Paraguay completo v2") or root.insertGroup(0, "Río Paraguay completo v2")
def prof(fn, nombre, grupo, visible):
    l = QgsRasterLayer(fn, nombre)
    if not l.isValid(): print("no se pudo", fn); return
    sh = QgsColorRampShader(0, 3); sh.setColorRampType(QgsColorRampShader.Interpolated)
    sh.setColorRampItemList([QgsColorRampShader.ColorRampItem(0.0, QColor("#bfe9ff"), "0 m"), QgsColorRampShader.ColorRampItem(1.0, QColor("#5bb4f0"), "1 m"),
                             QgsColorRampShader.ColorRampItem(2.0, QColor("#1f6fd1"), "2 m"), QgsColorRampShader.ColorRampItem(3.0, QColor("#0b2f8a"), "3+ m")])
    rs = QgsRasterShader(); rs.setRasterShaderFunction(sh)
    r = QgsSingleBandPseudoColorRenderer(l.dataProvider(), 1, rs); r.setClassificationMin(0); r.setClassificationMax(3)
    l.setRenderer(r); l.renderer().setOpacity(0.6); P.addMapLayer(l, False); grupo.addLayer(l).setItemVisibilityChecked(visible)
def paleta(fn, nombre, grupo, clases, visible=False):
    if not os.path.exists(fn): return
    l = QgsRasterLayer(fn, nombre)
    l.setRenderer(QgsPalettedRasterRenderer(l.dataProvider(), 1, [QgsPalettedRasterRenderer.Class(v, QColor(c), t) for v, c, t in clases]))
    l.renderer().setOpacity(0.6); P.addMapLayer(l, False); grupo.addLayer(l).setItemVisibilityChecked(visible)
for capa in ["reglas", "eje"]:
    v = QgsVectorLayer(RC + f"/rio_paraguay_completo/01_eje/eje_rio_paraguay_completo.gpkg|layername={capa}", capa + " río Paraguay", "ogr")
    v.setOpacity(0.8); P.addMapLayer(v, False); G.addLayer(v)
ESC = [("record_mas_2m", "récord +2 m"), ("record_mas_1p5m", "récord +1,5 m"), ("record_mas_1m", "récord +1 m"),
       ("record_mas_0p5m", "récord +0,5 m"), ("record", "récord histórico"), ("serie_2026-12-19", "19-dic (actual)")]
for carpeta, nombre in [("rio_paraguay_completo/v3/union", "v3 (ceros ICESat-2) río completo (unión de los 3 tramos)"),
                        ("rio_paraguay_completo/v3/norte", "v3 A Norte: Bahía Negra–Concepción"),
                        ("rio_paraguay_completo/v3/centro_concepcion_rosario", "v3 C Centro: Concepción–Rosario"),
                        ("rio_paraguay_completo/v3/sur", "v3 B Sur: Rosario–confluencia"),
                        ("rio_paraguay_completo/union", "v2 (ceros SWOT, reemplazado) río completo"), ("rio_paraguay_norte", "v2 A Norte (reemplazado)"),
                        ("rio_paraguay_completo/centro_concepcion_rosario", "v2 C Centro (reemplazado)"), ("rio_paraguay_sur", "v2 B Sur (reemplazado)")]:
    B = RC + "/" + carpeta
    if not os.path.isdir(B + "/profundidad"): continue
    g = G.findGroup(nombre) or G.addGroup(nombre)
    union = carpeta.endswith("v3/union")
    for clave, et in ESC:
        prof(f"{B}/profundidad/prof_{clave}.tif", f"{et}", g, union and clave == "serie_2026-12-19")
    gs = g.findGroup("serie diaria 1–18 dic") or g.addGroup("serie diaria 1–18 dic")
    for fn in sorted(glob.glob(B + "/profundidad/prof_serie_*.tif"), reverse=True)[1:]:
        prof(fn, "prof. " + os.path.basename(fn)[11:21], gs, False)
    gs.setExpanded(False)
    paleta(B + "/area_calculo.tif", "área de cálculo", g, [(1, "#bdbdbd", "área de cálculo")])
    paleta(B + "/agua_permanente.tif", "agua permanente (JRC ≥50 %)", g, [(1, "#2b83ba", "agua permanente")])
    for fn in glob.glob(B + "/sentinel1/comparacion_dic*_VH20_*.tif"):
        paleta(fn, "modelo vs Sentinel-1 VH<−20 dB " + os.path.basename(fn)[12:17], g, [(2, "#2c7bb6", "ambos"), (3, "#fdae61", "solo modelo"), (4, "#d7191c", "solo radar")])
    g.setExpanded(union); g.setItemVisibilityChecked(union)
print("Listo: río Paraguay completo cargado (semitransparente).")
