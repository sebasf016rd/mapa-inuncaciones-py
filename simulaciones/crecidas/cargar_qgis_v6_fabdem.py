# Crecidas v6 FABDEM (28-dic-2026): igual que v5 (serie 1–27 dic + récord nuevo … +4 m) pero con terreno FABDEM V1-2
# (sin edificios ni árboles; Hawker et al. 2022, CC BY-NC-SA 4.0). Río Paraguay v6 (3 tramos + unión), Paraná T1 v6 y T2 v5,
# empalme confluencia v6. Todo semitransparente; encendidos solo 27-dic y récord nuevo +4 m. En la consola Python de QGIS:
# exec(open(r"D:/KAO/test/Floods Itapua/crecidas_rios/cargar_qgis_v6_fabdem.py", encoding="utf-8").read())
import os, glob
from qgis.core import (QgsProject, QgsRasterLayer, QgsVectorLayer, QgsColorRampShader, QgsRasterShader,
                       QgsSingleBandPseudoColorRenderer, QgsPalettedRasterRenderer)
from qgis.PyQt.QtGui import QColor
RC = r"D:/KAO/test/Floods Itapua/crecidas_rios"
P = QgsProject.instance(); root = P.layerTreeRoot()
G = root.findGroup("Crecidas v6 FABDEM (hasta 27-dic, récord nuevo)") or root.insertGroup(0, "Crecidas v6 FABDEM (hasta 27-dic, récord nuevo)")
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
for gpkg, capa, et in [("rio_paraguay_completo/01_eje/eje_rio_paraguay_completo.gpkg", "reglas", "reglas río Paraguay"), ("rio_parana/01_ejes/ejes_rio_parana.gpkg", "reglas", "reglas río Paraná")]:
    v = QgsVectorLayer(RC + f"/{gpkg}|layername={capa}", et, "ogr"); v.setOpacity(0.8); P.addMapLayer(v, False); G.addLayer(v)
ESC = [("record_mas_4m", "récord nuevo +4 m"), ("record_mas_3p5m", "récord nuevo +3,5 m"), ("record_mas_3m", "récord nuevo +3 m"),
       ("record_mas_2p5m", "récord nuevo +2,5 m"), ("record_mas_2m", "récord nuevo +2 m"), ("record_mas_1p5m", "récord nuevo +1,5 m"),
       ("record_mas_1m", "récord nuevo +1 m"), ("record_mas_0p5m", "récord nuevo +0,5 m"), ("record", "récord nuevo"), ("serie_2026-12-27", "27-dic (actual)")]
for carpeta, nombre, encendido in [("rio_paraguay_completo/v6_fabdem/union", "Río Paraguay v6 FABDEM río completo (unión)", True),
                                   ("rio_paraguay_completo/v6_fabdem/norte", "Río Paraguay v6 FABDEM A Norte: Bahía Negra–Concepción", False),
                                   ("rio_paraguay_completo/v6_fabdem/centro_concepcion_rosario", "Río Paraguay v6 FABDEM C Centro: Concepción–Rosario", False),
                                   ("rio_paraguay_completo/v6_fabdem/sur", "Río Paraguay v6 FABDEM B Sur: Rosario–confluencia", False),
                                   ("rio_parana/T1_v6_fabdem", "Paraná T1 v6 FABDEM Yacyretá – confluencia", True),
                                   ("rio_parana/T2_v5_fabdem", "Paraná T2 v5 FABDEM Itaipú – Itacuá", True),
                                   ("rio_parana/union_confluencia_v6_fabdem", "Confluencia v6: máximo Paraná T1 v6 + Paraguay sur v6", False)]:
    B = RC + "/" + carpeta
    if not os.path.isdir(B + "/profundidad"): continue
    g = G.findGroup(nombre) or G.addGroup(nombre)
    for clave, et in ESC:
        prof(f"{B}/profundidad/prof_{clave}.tif", et, g, encendido and clave in ("record_mas_4m", "serie_2026-12-27"))
    gs = g.findGroup("serie diaria 1–26 dic") or g.addGroup("serie diaria 1–26 dic")
    for fn in sorted(glob.glob(B + "/profundidad/prof_serie_*.tif"), reverse=True)[1:]:
        prof(fn, "prof. " + os.path.basename(fn)[11:21], gs, False)
    gs.setExpanded(False)
    paleta(B + "/area_calculo.tif", "área de cálculo", g, [(1, "#bdbdbd", "área de cálculo")])
    paleta(B + "/agua_permanente.tif", "agua permanente (JRC ≥50 %)", g, [(1, "#2b83ba", "agua permanente")])
    g.setExpanded(encendido and "unión" in nombre); g.setItemVisibilityChecked(encendido)
print("Listo: crecidas v6 FABDEM cargadas (semitransparente).")
