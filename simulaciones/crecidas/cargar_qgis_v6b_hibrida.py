# Crecidas v6b HÍBRIDA (28-dic-2026): DEM = FABDEM V1-2 (sin edificios ni árboles; Hawker et al. 2022, CC BY-NC-SA 4.0) dentro de
# las manchas urbanas de OSM (landuse urbano + densidad de edificios), Copernicus GLO-30 en el resto, transición de 150 m.
# Mismos escenarios que v5/v6. Todo semitransparente; encendidos 27-dic y récord nuevo +4 m. En la consola Python de QGIS:
# exec(open(r"D:/KAO/test/Floods Itapua/crecidas_rios/cargar_qgis_v6b_hibrida.py", encoding="utf-8").read())
import os, glob
from qgis.core import (QgsProject, QgsRasterLayer, QgsVectorLayer, QgsColorRampShader, QgsRasterShader,
                       QgsSingleBandPseudoColorRenderer, QgsPalettedRasterRenderer)
from qgis.PyQt.QtGui import QColor
RC = r"D:/KAO/test/Floods Itapua/crecidas_rios"
P = QgsProject.instance(); root = P.layerTreeRoot()
G = root.findGroup("Crecidas v6b híbrida (hasta 27-dic, récord nuevo)") or root.insertGroup(0, "Crecidas v6b híbrida (hasta 27-dic, récord nuevo)")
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
for carpeta, nombre, encendido in [("rio_paraguay_completo/v6b_hibrida/union", "Río Paraguay v6b híbrida río completo (unión)", True),
                                   ("rio_paraguay_completo/v6b_hibrida/norte", "Río Paraguay v6b híbrida A Norte: Bahía Negra–Concepción", False),
                                   ("rio_paraguay_completo/v6b_hibrida/centro_concepcion_rosario", "Río Paraguay v6b híbrida C Centro: Concepción–Rosario", False),
                                   ("rio_paraguay_completo/v6b_hibrida/sur", "Río Paraguay v6b híbrida B Sur: Rosario–confluencia", False),
                                   ("rio_parana/T1_v6b_hibrida", "Paraná T1 v6b híbrida Yacyretá – confluencia", True),
                                   ("rio_parana/T2_v5b_hibrida", "Paraná T2 v5b híbrida Itaipú – Itacuá", True),
                                   ("rio_parana/union_confluencia_v6b_hibrida", "Confluencia v6b: máximo Paraná T1 v6b + Paraguay sur v6b", False)]:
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
print("Listo: crecidas v6b híbrida cargadas (semitransparente).")
# máscara urbana (peso de FABDEM, 0–100 %), apagada
for zn in ("oriental_norte", "oriental_sur"):
    l = QgsRasterLayer(RC + f"/v6b_hibrida/dem_recortados_hibrido/dem_zona_{zn}_32721_hibrido_peso_fabdem.tif", f"peso FABDEM (zona urbana) {zn}")
    if l.isValid():
        l.renderer().setOpacity(0.5); P.addMapLayer(l, False); G.addLayer(l).setItemVisibilityChecked(False)
