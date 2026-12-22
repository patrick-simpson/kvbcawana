# Finishes scenes.py's renders: python finish.py <renders folder> <web files folder>  (needs numpy, pillow, opencv)
# soft glow round the lit bulbs, light grain against banding, then small web files
import numpy as np, os, sys
from PIL import Image, ImageFilter
SRC,OUT=sys.argv[1:3]; os.makedirs(OUT,exist_ok=True)
rng=np.random.default_rng(5)
def load(n): 
    import cv2
    a=cv2.imread(f'{SRC}/{n}.png',cv2.IMREAD_UNCHANGED).astype(np.float32)/65535
    return a[...,[2,1,0]+([3] if a.shape[2]==4 else [])]
def glow(a,k):
    import cv2
    hot=np.clip(a-.72,0,1)*(1/.28)*np.clip(a.max(2,keepdims=True),0,1)
    g=sum(cv2.GaussianBlur(hot,(0,0),s)*w for s,w in((6,.55),(18,.8),(46,.9)))
    return 1-(1-np.clip(a,0,1))*(1-np.clip(g*k,0,1))
def save(a,name,q):
    a=a+(rng.random(a.shape[:2])[...,None]-.5)*(1.6/255) if a.shape[2]==3 else a
    im=Image.fromarray((np.clip(a,0,1)*255+.5).astype(np.uint8))
    p=f'{OUT}/{name}'; im.save(p,quality=q,method=6) if p.endswith('webp') else im.save(p,quality=q,optimize=True,progressive=True)
    print(name,os.path.getsize(p)//1024,'KB')
for n,k in(('mantel',.55),('table',.7),('village',.6)):
    save(load(n+'-off'),n+'-off.webp',74); save(glow(load(n+'-on'),k),n+'-on.webp',76)
save(glow(load('woods-on'),.5),'woods.webp',72)
d=load('drift-on'); ys=np.where(d[...,3].max(1)>.02)[0][0]; print('drift top',ys,ys/19.2)
top=int(ys)-6; save(d[top:],'drift.webp',78); print('crop from',top)
