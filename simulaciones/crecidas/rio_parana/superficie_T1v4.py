# T1 v4 (21-dic-2026): misma superficie que T1 v3 (ceros ICESat-2, empalme con el río Paraguay v3), SOLO escenarios nuevos
# récord +2,5 / +3 / +3,5 / +4 m (la serie y récord…+2 m siguen en T1_yacyreta_confluencia_v3).
from superficie_T1v3 import *
ESC = [dict(clave=nom, niv=REC + inc, obs=0, conf=fin_paraguay(REC_PY + inc))
       for inc, nom in [(2.5, "record_mas_2p5m"), (3.0, "record_mas_3m"), (3.5, "record_mas_3p5m"), (4.0, "record_mas_4m")]]
DESCRIPCION = "v4 (solo récord +2,5…+4 m) sobre " + DESCRIPCION
