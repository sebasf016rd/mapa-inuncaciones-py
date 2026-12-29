# GIF a partir de los cuadros PNG de un video (entorno base: imageio)
import imageio.v2 as iio, glob, sys, os
d = sys.argv[1]; fs = sorted(glob.glob(d + "/cuadros/*.png"))
fr = [iio.imread(f)[::2, ::2] if "--mitad" in sys.argv else iio.imread(f) for f in fs]
dur = [250 if "serie_" in f else 700 for f in fs]; dur[-1] = 1500
iio.mimsave(sys.argv[2], fr, duration=dur, loop=0); print(len(fr), sum(dur) / 1000, "s")
