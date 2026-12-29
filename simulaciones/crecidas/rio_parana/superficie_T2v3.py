# T2 v3 (21-dic-2026): misma superficie que T2 v2 (perfil SWOT + ICESat-2), SOLO escenarios nuevos récord +2,5 / +3 / +3,5 / +4 m
# (la serie y récord…+2 m siguen en T2_itaipu_itacua_v2).
from superficie_T2v2 import *
ESC = [dict(clave=nom, H=REC + inc, obs=0) for inc, nom in [(2.5, "record_mas_2p5m"), (3.0, "record_mas_3m"), (3.5, "record_mas_3p5m"), (4.0, "record_mas_4m")]]
DESCRIPCION = "v3 (solo récord +2,5…+4 m) sobre " + DESCRIPCION
