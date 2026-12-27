"""The published averages (data/averages.json) as smooth curves, in our signs, measured from the way our own body stands."""
import json, numpy as np
from app import DATA
A=json.load(open(DATA+'averages.json')); G=np.linspace(0,1,51)
def smooth(y,n=10):
    """closed curve without its corners: n waves are enough for a step"""
    y=np.asarray(y,float); y=y[:-1]-np.linspace(0,1,len(y))[:-1]*(y[-1]-y[0]); f=np.fft.rfft(y); f[n+1:]=0; y=np.fft.irfft(f,len(y)); return np.r_[y,y[0]]
def per(y):
    from scipy.interpolate import CubicSpline
    s=CubicSpline(G,smooth(y),bc_type='periodic'); return lambda x: s(np.asarray(x)%1)
def at(rows,v,name,key='speed',k='mean'):
    """a curve at speed v, between the measured speeds (never beyond them)"""
    r=[c for c in rows if name in c['curves']]; s=[c[key] if key in c else c['speed'] for c in r]; Y=np.array([c['curves'][name][k] for c in r],float); return np.array([np.interp(v,s,y) for y in Y.T])
def walk(v,name,k='mean'): return at(A['walk'],v,name,'arms_speed' if name in A['walk'][0]['curves'] and A['walk'][0]['curves'][name]['of']=='schreiber2019' else 'speed',k)
def walk0(name,k='mean'): return np.array(A['walk_131']['curves'][name][k],float)
def run(v,name,k='mean'): return at(A['run'],v,name,k=k)
def level(v,name,running=False,k='mean'): return at(A['muscles']['run' if running else 'walk'],v,name,k=k)/100
def timing(v,name,k='mean'): return at(A['muscles']['timing'],v,name,k=k)
def other(y): y=np.asarray(y,float); return np.r_[y[25:-1],y[:26]]                   # the same half a cycle later: the other side
def step(v,h=1.709):
    """step length while walking, m: published formula, 4.7 % shorter as in our target (.604 m at 1.13 m/s)"""
    c=A['by_speed']['walk']['coefficients']; return .953*c['a']*h*(v/np.sqrt(9.81*h))**c['b']
def toe_off(v): c=A['by_speed']['walk']['coefficients']; return (c['toe0']+c['toe1']*np.log(v)+.6)/100
