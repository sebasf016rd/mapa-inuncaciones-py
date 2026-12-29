import imageio.v2 as iio, glob, sys
fs=sorted(glob.glob(sys.argv[1]+"/cuadros/*.png"))
frames=[];dur=[]
for f in fs:
    frames.append(iio.imread(f)); dur.append(250 if "serie_" in f else 750)
dur[-1]=1500
iio.mimsave(sys.argv[1]+"/crecida_concepcion_rosario.gif",frames,duration=dur,loop=0)
print(len(frames), sum(dur)/1000)
