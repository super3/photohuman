// What earrings are made of: polished metal, a cut stone in which light is followed from facet to facet, and pearl. One ordinary opaque surface, so shadows, depth and motion come with it.
import { MeshMaterial } from '../core/renderer.js';
import { CUT } from '../jewels.js';
const f = x => x.toFixed(6), { sin, cos, tan, atan, PI } = Math;
/** The planes of the cut as GLSL constants, from the same numbers as the mesh. */
const star = (() => { const h = tan(CUT.crown) * (1 - CUT.table), r = CUT.table * cos(PI / 8), z = tan(CUT.crown) * (1 - CUT.star * cos(PI / 8)), a = atan((h - z) / (CUT.star - r)); return [sin(a), cos(a), r * sin(a) + h * cos(a)]; })(), LOW = CUT.main + .025;
const VERT = `layout(location=0) in vec3 aP;layout(location=1) in vec3 aN;layout(location=2) in vec4 aT;uniform mat4 uM[6],uMP[6];flat out int vK;out vec4 vT; /* two ears: what sits in the lobe, what hangs, the clasp */
void geometry(out vec3 P,out vec3 N,out vec3 Q,out vec2 uv){vK=gl_InstanceID*3+int(aT.w+.5)/16;P=(uM[vK]*vec4(aP,1.)).xyz;Q=(uMP[vK]*vec4(aP,1.)).xyz;N=mat3(uM[vK])*aN;uv=vec2(0);vT=vec4(aT.xyz,float((int(aT.w+.5))%16));}`;
const FRAG = `flat in int vK;in vec4 vT;uniform mat4 uM[6];uniform vec4 uMetal;uniform vec3 uSide,uSkin;uniform float uShow; /* mirror colour + roughness, straight out of the head to its left, this person's skin */
void clip_(){if(uShow<1.||uLayA.w>-5.){float n=ign(gl_FragCoord.xy,uTime.z);if(min(uShow,layer(uLayA.w,vP))<=n)discard;}}
vec3 out_(){return vK<3?uSide:-uSide;}
/* what a ray sees that leaves the earring: the room, or cheek and neck when it goes towards the head */
vec3 around(vec3 R,float rough,float sh[4]){float into=smoothstep(.05,-.5,dot(R,out_())),gr=smoothstep(-.35,-.8,R.y)*.6;vec3 s=envSpecular(R,rough)*specShadow(R,rough,sh);return mix(s,uSkin*envSpecular(normalize(out_()+vec3(0,.3,0)),1.)*.62,max(into,gr));}
vec3 glint(vec3 N,vec3 V,vec3 F0,float rough,float ao,float sh[4]){float NoV=saturate(dot(N,V))+1e-3;vec2 e=envBRDF(rough,NoV);vec3 s=around(reflect(-V,N),rough,sh)*(F0*e.x+e.y)*specOcc(NoV,ao,rough);
 for(int i=0;i<lightCount();i++){if(uLCol[i].w<.5)continue;vec3 L=uLDir[i].xyz,H=normalize(L+V);float nl=saturate(dot(N,L)),a=max(rough*rough,uLDir[i].w*.25);if(nl>0.)s+=uLCol[i].rgb*nl*sh[i]*min(D_GGX(saturate(dot(N,H)),a)*V_Smith(NoV,nl,a),60.)*F_Schlick(F0,saturate(dot(H,V)));}return s;}
/* one ray of light on its way through the stone: the nearest plane it meets from within */
void meet(vec3 n,float d,vec3 o,vec3 v,inout float t,inout vec3 m){float c=dot(n,v);if(c>1e-4){float q=(d-dot(n,o))/c;if(q<t){t=max(q,0.);m=n;}}}
vec3 lamp(vec3 R,float sh[4]){vec3 s=vec3(0);for(int i=0;i<lightCount();i++){if(uLCol[i].w<.5)continue;float r=max(uLDir[i].w,.07),c=cos(r);s+=uLCol[i].rgb*sh[i]*smoothstep(c-.6*(1.-c),c+.6*(1.-c),dot(R,uLDir[i].xyz))/(PI*r*r);}return s;}
vec3 stone(vec3 N,vec3 V,float ao,float sh[4]){mat3 M=mat3(uM[vK]);vec3 n=normalize(N*M),v=normalize(-V*M),o=vT.xyz;float c=saturate(-dot(n,v)),F=.172+.828*pow5(1.-c);vec3 R=reflect(-V,N),sum=F*(around(R,.03,sh)+lamp(R,sh));
 vec3 d=refract(v,n,1./2.417),thr=vec3(1.-F),deep=uMetal.rgb*envSpecular(out_(),1.)*.16*ao;
 for(int b=0;b<5;b++){float t=9.;vec3 m=vec3(0,0,1);meet(vec3(0,0,1),${f(tan(CUT.crown) * (1 - CUT.table))},o,d,t,m);
  for(int k=0;k<8;k++){float a=float(k)*PI/4.;vec2 u=vec2(cos(a),sin(a)),w=vec2(cos(a+PI/8.),sin(a+PI/8.));meet(vec3(u*${f(sin(CUT.crown))},${f(cos(CUT.crown))}),${f(sin(CUT.crown))},o,d,t,m);meet(vec3(w*${f(star[0])},${f(star[1])}),${f(star[2])},o,d,t,m);meet(vec3(u*${f(sin(CUT.main))},${f(-cos(CUT.main))}),${f(sin(CUT.main))},o,d,t,m);
   vec2 p=vec2(cos(a+PI/16.),sin(a+PI/16.)),q=vec2(cos(a-PI/16.),sin(a-PI/16.));meet(vec3(p*${f(sin(LOW))},${f(-cos(LOW))}),${f(sin(LOW))},o,d,t,m);meet(vec3(q*${f(sin(LOW))},${f(-cos(LOW))}),${f(sin(LOW))},o,d,t,m);}
  o+=d*t;float ci=dot(d,m),s2=2.417*2.417*(1.-ci*ci);if(s2<1.){float ct=sqrt(1.-s2),f_=.172+.828*pow5(1.-ct);vec3 g;
   if(m.z<0.)g=deep;else{ /* the colours part a little on their way out */vec3 r1=refract(d,-m,2.390),r2=refract(d,-m,2.417),r3=refract(d,-m,2.462);r1=M*(dot(r1,r1)>.5?r1:r2);r3=M*(dot(r3,r3)>.5?r3:r2);r2=M*r2;g=vec3(around(r1,.03,sh).r+lamp(r1,sh).r,around(r2,.03,sh).g+lamp(r2,sh).g,around(r3,.03,sh).b+lamp(r3,sh).b);}
   sum+=thr*(1.-f_)*g;thr*=f_;}
  d=reflect(d,m);if(thr.g<.03)break;}
 sum+=thr*deep*3.;return min(sum*mix(.85,1.5,smoothstep(.1,.9,dot(sum,vec3(.2126,.7152,.0722)))),vec3(16.))*mix(ao,1.,.5);} /* the blurred room has fewer small lamps than a real one: bright facets make up for it */
void surface(inout Out o){vec3 N=normalize(vN),V=normalize(uCam.xyz-vP);int m=int(vT.w+.5);float ao=screenAO(gl_FragCoord.xy)*hairAmbient(vP,N),nz=ign(gl_FragCoord.xy,uTime.z),sh[4];for(int i=0;i<4;i++)sh[i]=1.;vec3 d=envDiffuse(N)*ao,b=envDiffuse(-N)*ao;
 for(int i=0;i<lightCount();i++){vec3 L=uLDir[i].xyz;float nl=dot(N,L);sh[i]=shadow(i,vP,nl>0.?N:-N,nz,.002)*hairShadow(vP,L,nz,.002);vec3 c=uLCol[i].rgb*sh[i]/PI;d+=c*saturate(nl);b+=c*saturate(-nl);}
 vec3 dx=dFdx(N),dy=dFdy(N);float wide=min(.5*(dot(dx,dx)+dot(dy,dy)),.07); /* thin wires: a highlight never narrower than a pixel */
 if(m==1)o.specular=stone(N,V,ao,sh);
 else if(m==2){float c=saturate(dot(N,V)),r2=sqrt(sqrt(.0002+wide)),r1=sqrt(sqrt(.006+wide));vec3 orient=mix(vec3(1),.62+.5*cos(6.2832*(vec3(.02,.30,.62)+.62*c)),.26);
  float into=saturate(.5-.5*dot(N,out_()));vec3 cheek=uSkin*envDiffuse(normalize(out_()+vec3(0,0,.6)))*into; /* nacre is bright and lets light wander: what falls in on one side comes out on the other, and the lit skin beside it shines back */
  o.specular=(.68*d+.32*b+.5*cheek)*vec3(.86,.785,.69)*mix(vec3(1),orient,.4)*mix(.84,1.,c)+glint(N,V,vec3(.115,.105,.095)*orient,r1,ao,sh)*orient+glint(N,V,vec3(.03),r2,ao,sh);} /* cream body, the soft mirror of the nacre below, a clear skin on top */
 else o.specular=glint(N,V,uMetal.rgb,sqrt(sqrt(pow(uMetal.a,4.)+wide)),ao,sh);
 o.diffuse=vec3(0);o.sss=0.;o.albedo=vec3(.6);o.N=N;}`;

/** g: the module; g.mesh = {vao, count}, g.uniforms() the matrices of both ears, metal and skin. */
export function createJewel(engine, g) {
  const gl = engine.gl, mat = new MeshMaterial(engine, { name: 'earrings', views: ['skin', 'muscles'], vertex: VERT, fragment: FRAG, clip: true, uniforms: () => g.uniforms(), draw: () => { gl.bindVertexArray(g.mesh.vao); gl.drawElementsInstanced(gl.TRIANGLES, g.mesh.count, gl.UNSIGNED_SHORT, 0, 2); gl.bindVertexArray(null); }, visible: () => g.shown > 0 });
  engine.addMaterial(mat); const X = gl.getExtension('KHR_parallel_shader_compile'), all = Object.values(mat.prog);
  return { mat, /** Whether it can be used without waiting. */ compiled: () => !X || all.every(p => p.ready || gl.getProgramParameter(p.p, X.COMPLETION_STATUS_KHR)) };
}
