// The 3D stage: note highway, piano, fire, sparks and light show. Knows nothing about rules or sound.
import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';

const HALF = 5, LONG = 44, SPEED = 15, KEY = 3.1; // half the highway's width, its length, units per second, key length
const LOOKS = { // black, bone and fire only: two fire colours and the smoke
  inferno: ['#ff4206', '#ffae1a', '#2b0a04'], ember: ['#ff5a14', '#ffc46b', '#1c0b06'],
  blood: ['#e0150c', '#ff6a1f', '#230404'], ash: ['#ff7a2b', '#ffe3b8', '#17120f'],
};
const BONE = '#f3e4cb', EMBER = '#ff5210', AMBER = '#ffa62b'; // white keys, black keys, and anything burning or being held
const black = p => [1, 3, 6, 8, 10].includes(p % 12), NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
const NOISE = `
float hash(vec2 p){p=fract(p*vec2(123.34,456.21));p+=dot(p,p+45.32);return fract(p.x*p.y);}
float noise(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(hash(i),hash(i+vec2(1,0)),f.x),mix(hash(i+vec2(0,1)),hash(i+vec2(1,1)),f.x),f.y);}
float fbm(vec2 p){return noise(p)*.55+noise(p*2.1+7.)*.3+noise(p*4.3+3.)*.15;}`;

export const HOLD = 0.7; // notes at least this many seconds long must be held
export function createStage(canvas, calm) {
  const gl = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' });
  gl.toneMapping = THREE.ACESFilmicToneMapping; gl.toneMappingExposure = 0.95;
  const scene = new THREE.Scene(), cam = new THREE.PerspectiveCamera(60, 1, 0.1, 200);
  const target = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, samples: 4 });
  const comp = new EffectComposer(gl, target); comp.addPass(new RenderPass(scene, cam));
  const bloom = new UnrealBloomPass(new THREE.Vector2(4, 4), 0.3, 0.45, 1); comp.addPass(bloom); comp.addPass(new OutputPass());
  const U = { time: { value: 0 }, a: { value: new THREE.Color() }, b: { value: new THREE.Color() }, sky: { value: new THREE.Color() }, bass: { value: 0 }, beat: { value: 0 }, heat: { value: 0 }, over: { value: 0 }, scroll: { value: 0 }, bad: { value: 0 } };
  const shade = (vertexShader, fragmentShader, o = {}) => new THREE.ShaderMaterial({ uniforms: U, vertexShader, fragmentShader, ...o });
  const GLOW = { transparent: true, depthWrite: false, blending: THREE.AdditiveBlending };
  const UV = 'varying vec2 vUv;void main(){vUv=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}';
  const HEAD = 'uniform float time,bass,beat,heat,over,scroll,bad;uniform vec3 a,b,sky;varying vec2 vUv;' + NOISE;
  const add = (geo, mat, x = 0, y = 0, z = 0) => { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); m.frustumCulled = false; scene.add(m); return m; };

  // ---------- the window's picture: each frame is the last one, zoomed and twisted, with the live waveform drawn on top ----------
  const VZ = 320, vizRT = [0, 1].map(() => new THREE.WebGLRenderTarget(VZ, VZ, { type: THREE.HalfFloatType, depthBuffer: false })); let vizI = 0, vizTurn = 0;
  const sound = new THREE.DataTexture(new Uint8Array(128 * 4), 128, 1); sound.magFilter = sound.minFilter = THREE.LinearFilter; sound.wrapS = THREE.RepeatWrapping;
  U.viz = { value: null }; U.sound = { value: sound }; U.dt = { value: 0 }; U.kind = { value: 0 };
  const vizScene = new THREE.Scene(), vizCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  vizScene.add(new THREE.Mesh(new THREE.PlaneGeometry(2, 2), shade(UV, HEAD + `uniform sampler2D viz,sound;uniform float dt,kind;
    mat2 rot(float t){float c=cos(t),s=sin(t);return mat2(c,-s,s,c);}
    vec3 tint(float t){float k=.5+.5*sin(t);return mix(mix(a*.55,a,smoothstep(0.,.5,k)),mix(b,vec3(1.,.9,.74),.45),smoothstep(.5,1.,k));}
    void main(){vec2 p=vUv*2.-1.;float r=length(p),g=atan(p.x,p.y),k=dt*60.;
    float way=mod(kind,4.);vec2 q=p;
    if(way<1.)q=rot((.012+.02*bass)*k*sin(time*.23))*q*(1.-(.012+.03*bass)*k);           // rushing outwards
    else if(way<2.)q=rot(.035*k*(1.-r)*(.5+bass))*q*(1.-.010*k);                           // whirlpool
    else if(way<3.)q=q*(1.+(.010+.012*bass)*k*sin(g*6.+time)*.8-.008*k);                    // breathing petals
    else q=rot(-.014*k)*q*(1.-.02*k*cos(r*9.-time*2.));                                    // ripples
    q+=.0035*k*vec2(sin(p.y*7.+time*1.3),cos(p.x*6.-time*1.1));
    vec3 c=max(vec3(0.),texture2D(viz,q*.5+.5).rgb*pow(.94,k)-.006*k);
    float turn=abs(g)/3.14159;float w=texture2D(sound,vec2(turn*.9+.03,.5)).r-.5;
    float ring=.36+.12*bass+w*.75;c+=tint(time*.7+turn*4.)*smoothstep(.03,.0,abs(r-ring))*(.25+.5*bass);
    float seg=abs(fract(g/6.28318*12.+.5)-.5)*2.;float s=texture2D(sound,vec2(.02+r*.55,.5)).g;
    c+=tint(time*.4+r*6.+2.)*smoothstep(.16,.0,seg/max(.12,s*1.5))*s*s*.2*smoothstep(1.02,.9,r);
    c+=tint(time)*beat*smoothstep(.06,.0,abs(r-.12))*.4;
    float m=max(c.r,max(c.g,c.b));if(!(m<50.))c=vec3(0.),m=0.;gl_FragColor=vec4(c*min(1.,1.1/max(m,.001)),1.);}`, { depthTest: false, depthWrite: false })));
  function drawWindow(dt) {
    U.dt.value = Math.min(dt, 0.05); U.viz.value = vizRT[vizI].texture; vizI ^= 1; const old = gl.getRenderTarget(); gl.setRenderTarget(vizRT[vizI]); gl.render(vizScene, vizCam); gl.setRenderTarget(old); U.viz.value = vizRT[vizI].texture;
  }

  // ---------- hell: a portal at the end of the road, lava below, rock spires either side ----------
  U.petal = { value: Array.from({ length: 12 }, () => new THREE.Vector4()) };
  const back = add(new THREE.PlaneGeometry(200, 130), shade(UV, HEAD + `uniform vec4 petal[12];uniform sampler2D viz;
    void main(){vec2 p=(vUv-vec2(.5,.47))*vec2(200.,130.)/13.5;float r=length(p),g=atan(p.x,p.y);if(g<0.)g+=6.28318;
    // smoke, lit from below and by the portal
    vec2 w=p*vec2(.35,.6);float s1=fbm(w+vec2(time*.05,-time*.09)),s2=fbm(w*1.9+s1*2.5+vec2(-time*.04,-time*.13));
    float low=smoothstep(3.2,-1.6,p.y);vec3 smoke=sky*(.35+1.5*s1)+mix(a,b,s2)*pow(s2,2.5)*(.35+1.3*low)*(.7+.9*bass+.5*beat);
    vec3 c=smoke+a*.55*exp(-abs(r-1.25)*2.6)*(.35+bass+beat*.4);
    // a far range on the horizon, sharp peaks in two layers
    for(int i=0;i<2;i++){float k=float(i),x=p.x*(1.1+k*.9)+k*3.7+20.,s=0.,amp=1.;for(int o=0;o<4;o++){float id=floor(x);s+=amp*max(0.,1.-abs(fract(x)-.5)*2.)*(.35+.65*hash(vec2(id,k+float(o))));x=x*2.17+1.3;amp*=.42;}
    float top=-1.15+s*(.95-k*.3)+smoothstep(1.,3.5,abs(p.x))*.35;float in1=smoothstep(.012,-.012,p.y-top);c=mix(c,sky*(.55-k*.3)+a*.10*smoothstep(-.6,.0,p.y-top)*(1.-k),in1);c+=mix(a,b,.3)*smoothstep(.03,.0,abs(p.y-top))*(.35-k*.15);}
    // the portal: the music's picture behind twelve cracked shards, one per note
    float jag=fbm(vec2(g*6.,1.))*.10+fbm(vec2(g*17.,time*.6))*.09;float rim=1.18+jag*.6;float inside=smoothstep(rim,rim-.03,r);
    float pa=g/6.28318*12.+.5+(noise(vec2(r*5.,floor(g/6.28318*12.+.5)*3.))-.5)*.16*smoothstep(.25,.7,r);float pi=mod(floor(pa),12.);vec4 on=petal[int(pi)];
    float crack=smoothstep(.0,.028,min(fract(pa),1.-fract(pa))*r*.52)*smoothstep(.0,.02,abs(r-.30-.03*sin(g*5.)));
    vec3 show=texture2D(viz,clamp(p/2.5+.5,0.,1.)+(noise(p*9.)-.5)*.010).rgb;
    vec3 glass=pow(show,vec3(1.3))*1.5+on.rgb*on.a*(.35+.5*noise(p*6.+pi))*step(.3,r)+sky*.12;
    c=mix(c,glass*(.08+.92*crack),inside);
    // burning edge
    float e=r-rim;float tongue=fbm(vec2(g*7.,r*4.-time*1.8))*.42;float burn=smoothstep(tongue,.0,e)*smoothstep(-.07,.0,e);
    c+=mix(mix(a,b,.4),vec3(1.,.85,.5),smoothstep(.12,.0,e))*burn*(.9+.8*beat+.6*bass);
    gl_FragColor=vec4(c,1.);}`, { depthWrite: false }), 0, 12.5, -72);
  back.renderOrder = -10;
  add(new THREE.PlaneGeometry(120, 90).rotateX(-Math.PI / 2), shade(UV, HEAD + `
    void main(){vec2 p=vec2((vUv.x-.5)*24.,vUv.y*18.-scroll*.075);vec2 w=p+vec2(fbm(p*.9),fbm(p*.9+9.))*1.6;vec2 i=floor(w),f=fract(w);float d1=9.,d2=9.;
    for(int y=-1;y<=1;y++)for(int x=-1;x<=1;x++){vec2 g=vec2(x,y),o=vec2(hash(i+g),hash(i+g+31.));float d=length(g+o-f);if(d<d1){d2=d1;d1=d;}else if(d<d2)d2=d;}
    float crack=smoothstep(.085,.0,d2-d1),halo=smoothstep(.5,.0,d2-d1);float flow=.5+.7*noise(p*1.4-vec2(0.,time*.5));float near=smoothstep(1.,.3,vUv.y)*smoothstep(.02,.3,vUv.y);
    vec3 hotc=mix(a,vec3(1.,.55,.12),.45);hotc=mix(hotc,vec3(1.,.50,.12),over*.6);
    vec3 c=sky*.30*(.4+noise(p*5.))+hotc*(crack*(.75+bass*1.2+heat*.5)+halo*halo*.16)*flow*(.35+.65*near);gl_FragColor=vec4(c,1.);}`), 0, -4, -28);
  // hell's mountains: four cuts of rock, each a few jagged spikes grown together, used at many sizes, turns and leans
  const rnd = n => { const v = Math.sin(n * 127.1) * 43758.5453; return v - Math.floor(v); };
  const rock = (spikes, seed) => { const pos = [];
    spikes.forEach(([x, z, h, rad, lx, lz, bend = 1], si) => { const K = 6, L = 8, at = (l, k) => { const u = l / L, y = l && l < L ? u + (rnd(seed + si * 31 + l * 7 + k * 3) - 0.5) * 0.09 : u, w = rad * (1 - u) ** 0.85 * (l < L ? 0.62 + 0.76 * rnd(seed + si * 17 + l * 5 + (k % K) * 11) : 0), g = (k % K) / K * Math.PI * 2 + (l % 2) * 0.35; return [x + lx * y ** bend + Math.sin(g) * w, y * h, z + lz * y ** bend + Math.cos(g) * w]; };
      for (let l = 0; l < L; l++) for (let k = 0; k < K; k++) { const A = at(l, k), B = at(l, k + 1), C = at(l + 1, k), D = at(l + 1, k + 1); pos.push(...A, ...B, ...C); if (l < L - 1) pos.push(...B, ...D, ...C); } });
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.computeVertexNormals(); return g; }; // no shared corners, so every face stays flat and sharp
  const CUTS = [
    rock([[0, 0, 1, 0.62, 0.1, 0], [0.42, 0.2, 0.58, 0.36, 0.22, 0.1], [-0.45, 0.1, 0.42, 0.34, -0.25, 0], [0.05, 0.5, 0.33, 0.3, 0, 0.25]], 3), // a peak with shoulders
    rock([[0, 0, 1, 0.34, -0.12, 0.05], [0.24, 0.12, 0.3, 0.2, 0.2, 0]], 41), // a needle
    rock([[0, 0, 1, 0.46, 0.85, 0, 2.6], [-0.2, 0.2, 0.62, 0.32, 0.62, 0.1, 2.4], [0.1, -0.3, 0.36, 0.26, 0.4, -0.1, 2]], 77), // claws
    rock([[-0.3, 0, 0.86, 0.3, -0.4, 0], [0.12, 0.15, 1, 0.3, 0.12, 0.1], [0.45, -0.1, 0.68, 0.28, 0.5, 0], [-0.05, 0.42, 0.5, 0.24, -0.1, 0.4], [-0.55, 0.25, 0.38, 0.22, -0.4, 0.1]], 113), // a crown of thorns
  ];
  const N = 22, peaks = Array.from({ length: N * 2 }, (_, i) => { const j = i >> 1, side = i % 2 ? 1 : -1, far = rnd(i + 5) > 0.55, cut = Math.floor(rnd(i * 3 + 2) * 4), tall = rnd(i * 7 + 1);
    const h = (far ? 9 : 4.5) + tall ** 1.6 * (far ? 15 : 10), wide = (cut === 1 ? 2.6 : 3.1) + rnd(i + 90) * (far ? 3.2 : 1.1); return { j, side, cut, h, wide, x: side * ((far ? 13 : 9.1) + rnd(i + 60) * 1.8), z: 1.5 - j * 2.15 + rnd(i + 30) * 1.4, turn: cut === 2 ? (side > 0 ? Math.PI : 0) + (rnd(i + 9) - 0.5) * 1.6 : rnd(i + 9) * 6.28, lean: (rnd(i + 14) - 0.6) * 0.22 }; });
  const stone = new THREE.ShaderMaterial({ uniforms: U, side: THREE.DoubleSide,
    vertexShader: 'varying vec3 vP,vC,vN;varying float vH,vZ;void main(){vP=position;vN=mat3(instanceMatrix)*(normal/vec3(3.,10.,3.));vC=instanceColor;vH=length(instanceMatrix[1].xyz);vec4 m=modelViewMatrix*instanceMatrix*vec4(position,1.);vZ=-m.z;gl_Position=projectionMatrix*m;}',
    fragmentShader: `uniform vec3 a,b,sky;uniform float over,beat;varying vec3 vP,vC,vN;varying float vH,vZ;${NOISE}void main(){float y=vP.y*vH,side=vC.g;vec3 n=normalize(vN);
    float an=atan(vP.x,vP.z)*1.6+vC.b*9.;vec2 q=vec2(an,y*.42);vec2 w=q*1.5+vec2(fbm(q*1.3+vC.b*7.),fbm(q*1.3+4.))*1.5;float vein=abs(fbm(w)-.5);float cr=smoothstep(.045,.0,vein),halo=smoothstep(.16,.0,vein);
    float lv=vC.r*vH*1.15;float fill=smoothstep(lv+1.2,lv-1.2,y);vec3 g=mix(a,b,clamp(cr*.8+.1,0.,1.));g=mix(g,vec3(1.,.55,.16),over*.6);
    vec3 rock=(sky*.55+vec3(.030,.026,.030))*(.4+1.1*fbm(q*4.));vec3 c=rock*(.35+1.2*max(0.,dot(n,normalize(vec3(-side,.35,.5)))))+a*pow(max(0.,dot(n,vec3(-side*.8,0.,-.6))),2.)*(.06+.10*beat);
    c+=g*(cr*.85+halo*.12)*(.05+.95*fill)*(1.-over*.35);c+=mix(a,b,.3)*smoothstep(3.,0.,y)*.14;gl_FragColor=vec4(mix(sky*.6,c,smoothstep(80.,20.,vZ)),1.);}` });
  const mounts = CUTS.map((g, c) => { const own = peaks.filter(q => q.cut === c), m = new THREE.InstancedMesh(g, stone, Math.max(1, own.length)); m.count = own.length; m.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(Math.max(1, own.length) * 3), 3); m.frustumCulled = false; scene.add(m); return { m, own }; });

  // ---------- highway ----------
  const road = add(new THREE.PlaneGeometry(HALF * 2, LONG).rotateX(-Math.PI / 2), null, 0, 0, -LONG / 2);
  U.lanes = { value: new THREE.DataTexture(new Uint8Array(64 * 4), 64, 1) }; U.count = { value: 15 }; U.beats = { value: Array(12).fill(-99) }; U.bars = { value: Array(12).fill(0) };
  U.lanes.value.magFilter = U.lanes.value.minFilter = THREE.NearestFilter;
  road.material = shade(UV, HEAD + `uniform sampler2D lanes;uniform float count,beats[12],bars[12];
    void main(){float z=(1.-vUv.y),d=vUv.y*${LONG}.;float lx=vUv.x*count,fx=abs(fract(lx)-.5);
    vec4 ln=texture2D(lanes,vec2((floor(lx)+.5)/64.,.5));
    vec3 c=mix(vec3(.010,.007,.006),sky*.2,.5);c+=.012*step(.5,fract(floor(lx)*.5));
    float n=fbm(vec2(vUv.x*9.,(d+scroll)*.35));c+=mix(a,b,n)*pow(n,5.)*.14;
    c+=vec3(.46,.38,.30)*smoothstep(.485,.5,fx)*.45;
    for(int i=0;i<12;i++){float e=abs(d-beats[i]);c+=vec3(.78,.66,.50)*smoothstep(.09,.03,e)*(.18+.5*bars[i]);}
    c+=ln.rgb*ln.a*(exp(-d*.22)*.9+.05)*(1.-fx*.8);
    float edge=smoothstep(.46,.5,abs(vUv.x-.5));c+=mix(a,vec3(1.,.50,.10),over)*edge*(.25+beat*.35+over*.4);
    c+=vec3(.9,.16,.01)*over*pow(fbm(vec2(vUv.x*6.,(d+scroll*1.4)*.5)),3.)*.22;c+=vec3(.9,.0,.05)*bad*exp(-d*.12)*.4;
    float al=smoothstep(1.,.72,vUv.y);gl_FragColor=vec4(c,al*.96);}`, { transparent: true });
  const railMat = shade(UV, HEAD + 'void main(){vec3 c=mix(a,b,.5+.5*sin(vUv.x*9.+time*3.));c=mix(c,vec3(1.,.55,.15),over);c=mix(c,vec3(1.,.02,.05),bad);gl_FragColor=vec4(c*(.8+beat*.7+over*.3),1.);}');
  for (const s of [-1, 1]) add(new THREE.BoxGeometry(0.16, 0.34, LONG + 0.5), railMat, s * (HALF + 0.14), 0.08, -LONG / 2 + 0.2);
  add(new THREE.PlaneGeometry(HALF * 2, 0.5).rotateX(-Math.PI / 2), shade(UV, HEAD + 'void main(){float d=abs(vUv.y-.5)*2.;gl_FragColor=vec4(mix(vec3(1.),a,.3)*(1.-d)*(.8+beat*.8),(1.-d)*(1.-d));}', GLOW), 0, 0.03, -0.25);

  scene.add(new THREE.HemisphereLight('#ffe9cf', '#2a0d06', 0.7)); const sunL = new THREE.DirectionalLight('#fff', 1.3); sunL.position.set(-3, 9, 5); scene.add(sunL);
  const fireLight = new THREE.PointLight('#ff7a20', 0, 22, 1.5); fireLight.position.set(0, 3, -1.5); scene.add(fireLight);

  // ---------- notes ----------
  const MAX = 220, puck = new THREE.CylinderGeometry(0.36, 0.5, 0.3, 28, 1).scale(1, 1, 1), top = new THREE.CylinderGeometry(0.27, 0.31, 0.12, 28).translate(0, 0.2, 0);
  const inst = (geo, mat, n = MAX) => { const m = new THREE.InstancedMesh(geo, mat, n); m.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(n * 3).fill(1), 3); m.frustumCulled = false; m.count = 0; scene.add(m); return m; };
  const bases = inst(puck, new THREE.MeshStandardMaterial({ metalness: 0.35, roughness: 0.3 })), tops = inst(top, new THREE.MeshBasicMaterial());
  const rings = inst(new THREE.TorusGeometry(0.5, 0.055, 8, 32).rotateX(Math.PI / 2).translate(0, -0.12, 0), new THREE.MeshStandardMaterial({ metalness: 0.9, roughness: 0.22 }));
  const trails = inst(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2).translate(0, 0, -0.5), new THREE.ShaderMaterial({ uniforms: U, transparent: true, depthWrite: false,
    vertexShader: 'varying vec2 vUv;varying vec3 vC;varying float vL;void main(){vUv=uv;vL=length(instanceMatrix[2].xyz);vC=instanceColor;gl_Position=projectionMatrix*modelViewMatrix*instanceMatrix*vec4(position,1.);}',
    fragmentShader: HEAD + 'varying vec3 vC;varying float vL;void main(){float d=abs(vUv.x-.5)*2.,z=vUv.y*vL;float chev=smoothstep(.35,.5,abs(fract(z*.55-d*.45)-.5));float wall=smoothstep(.72,.84,d);gl_FragColor=vec4(vC*(.50+.55*chev+wall*1.3),.96);}' }));
  const ends = inst(new THREE.BoxGeometry(1, 0.16, 0.2).translate(0, 0.1, 0), new THREE.MeshBasicMaterial());
  const word = document.createElement('canvas'); word.width = 256; word.height = 80; { const g = word.getContext('2d'); g.font = '900 74px system-ui,sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.lineWidth = 12; g.strokeStyle = '#000'; g.lineJoin = 'round'; g.strokeText('HOLD', 128, 42); g.fillStyle = '#fff'; g.fillText('HOLD', 128, 42); }
  const words = inst(new THREE.PlaneGeometry(2.9, 0.92).rotateX(-0.95), new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(word), transparent: true, depthWrite: false, depthTest: false }));
  const sheet = document.createElement('canvas'); sheet.width = 1024; sheet.height = 128; { const g = sheet.getContext('2d'); g.font = '900 74px system-ui,sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillStyle = '#000'; NAMES.forEach((n, i) => { g.font = `900 ${n.length > 1 ? 56 : 78}px system-ui,sans-serif`; g.fillText(n, i * 85.33 + 42.6, 68); }); }
  const tex = new THREE.CanvasTexture(sheet); tex.anisotropy = 4;
  const labels = inst(new THREE.PlaneGeometry(0.62, 0.62).rotateX(-0.75).translate(0, 0.42, 0), new THREE.ShaderMaterial({ uniforms: { map: { value: tex } }, transparent: true, depthWrite: false, depthTest: false,
    vertexShader: 'varying vec2 vUv;void main(){vUv=vec2((uv.x+instanceColor.r)/12.,uv.y);gl_Position=projectionMatrix*modelViewMatrix*instanceMatrix*vec4(position,1.);}', fragmentShader: 'uniform sampler2D map;varying vec2 vUv;void main(){gl_FragColor=texture2D(map,vUv);}' }));

  // ---------- fire ----------
  const F = 72, fire = new THREE.InstancedBufferGeometry(); { const q = new THREE.PlaneGeometry(1, 1); fire.index = q.index; fire.setAttribute('position', q.attributes.position); fire.setAttribute('uv', q.attributes.uv); }
  const fa = (n, k) => { const x = new THREE.InstancedBufferAttribute(new Float32Array(F * k), k); x.setUsage(THREE.DynamicDrawUsage); fire.setAttribute(n, x); return x; };
  const fPos = fa('iPos', 3), fSize = fa('iSize', 2), fPow = fa('iPow', 1), fTint = fa('iTint', 3), flames = Array.from({ length: F }, (_, i) => ({ i, kind: '', power: 0, until: 0, born: -9, life: 1 }));
  { const s = fa('iSeed', 1); for (let i = 0; i < F; i++) s.array[i] = Math.random() * 90; }
  add(fire, new THREE.ShaderMaterial({ uniforms: U, ...GLOW, side: THREE.DoubleSide,
    vertexShader: 'attribute vec3 iPos,iTint;attribute vec2 iSize;attribute float iPow,iSeed;varying vec2 vUv;varying float vP,vS;varying vec3 vT;void main(){vUv=uv;vP=iPow;vS=iSeed;vT=iTint;vec4 m=modelViewMatrix*vec4(iPos,1.);m.xy+=vec2((uv.x-.5)*iSize.x,(uv.y-.06)*iSize.y);gl_Position=iPow<=.001?vec4(9.,9.,9.,1.):projectionMatrix*m;}',
    fragmentShader: `uniform float time;varying vec2 vUv;varying float vP,vS;varying vec3 vT;${NOISE}
    void main(){float x=(vUv.x-.5)*2.,y=vUv.y/clamp(vP,.15,1.);if(y>1.)discard;
    float n=fbm(vec2(x*1.7+vS,y*1.9-time*2.3+vS*3.)),m=fbm(vec2(x*3.6-vS,y*3.2-time*3.6));
    x+=((n-.5)*1.1+sin(y*5.-time*7.+vS)*.09)*y;float w=.62*pow(1.-y,.75)*smoothstep(-.18,.16,y)+.015;
    float f=(1.-abs(x)/w)*1.25-y*.2+(m-.55)*1.5*smoothstep(0.,.55,y);f=clamp(f,0.,1.)*smoothstep(0.,.03,y)*smoothstep(1.,.8,y)*min(1.,vP*2.);
    vec3 c=mix(vec3(.55,.03,.0),vec3(1.,.32,.02),smoothstep(.05,.35,f));c=mix(c,vec3(1.,.72,.18),smoothstep(.45,.95,f));c=mix(c,vec3(1.,.9,.6),smoothstep(.9,1.05,f));
    c=mix(c,vT*(.6+f),length(vT)>.01?.9-.45*smoothstep(.75,1.,f):0.);gl_FragColor=vec4(c*f*1.15,1.);}` })).renderOrder = 5;
  let burst = 0;
  const SIDE = 8, RAIL = 20, FREE = SIDE + RAIL; // first the tall jets, then the rows along the rails, the rest are bursts
  const setFlame = (i, x, y, z, w, h, p, tint) => { fPos.setXYZ(i, x, y, z); fSize.setXY(i, w, h); fPow.setX(i, p); fTint.setXYZ(i, ...(tint || [0, 0, 0])); };
  function flame(x, z, w, h, life, tint) { const f = flames[FREE + burst++ % (F - FREE)]; Object.assign(f, { x, z, w, h, life, born: U.time.value, tint, on: true }); }

  // ---------- sparks and rings ----------
  const S = 700, sg = new THREE.BufferGeometry(), sa = (n, k) => { const x = new THREE.BufferAttribute(new Float32Array(S * k), k); x.setUsage(THREE.DynamicDrawUsage); sg.setAttribute(n, x); return x; };
  const sPos = sa('position', 3), sVel = sa('vel', 3), sCol = sa('col', 3), sBorn = sa('born', 2); sBorn.array.fill(-99); let sNext = 0; U.px = { value: 1 };
  const pts = new THREE.Points(sg, new THREE.ShaderMaterial({ uniforms: U, ...GLOW,
    vertexShader: 'attribute vec3 vel,col;attribute vec2 born;uniform float time,px;varying vec3 vC;void main(){float t=time-born.x,k=t/born.y;vec3 p=position+vel*t+vec3(0.,-6.5*t*t,0.);p.y=max(p.y,.05);vC=col*(1.-k)*2.2;vec4 m=modelViewMatrix*vec4(p,1.);bool dead=k<0.||k>1.;gl_Position=dead?vec4(9.,9.,9.,1.):projectionMatrix*m;gl_PointSize=dead?0.:min(64.,px*(1.-k*.6)*46./max(1.,-m.z));}',
    fragmentShader: 'varying vec3 vC;void main(){float d=length(gl_PointCoord-.5)*2.;gl_FragColor=vec4(vC*pow(max(0.,1.-d),1.6),1.);}' })); pts.frustumCulled = false; scene.add(pts);
  function sparks(x, y, z, n, c, force = 1) {
    for (let i = 0; i < n; i++) { const k = sNext++ % S, g = Math.random() * 6.283, r = Math.random(); sPos.setXYZ(k, x, y, z); sVel.setXYZ(k, Math.cos(g) * r * 4.5 * force, (3 + Math.random() * 7) * force, Math.sin(g) * r * 3.5 * force - 1); const w = Math.random() * 0.6; sCol.setXYZ(k, c.r + (1 - c.r) * w, c.g + (0.8 - c.g) * w, c.b + (0.4 - c.b) * w); sBorn.setXY(k, U.time.value, 0.45 + Math.random() * 0.6); }
    for (const a of [sPos, sVel, sCol, sBorn]) a.needsUpdate = true;
  }
  const waves = Array.from({ length: 10 }, () => { const m = add(new THREE.RingGeometry(0.42, 0.5, 40).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ ...GLOW })); m.visible = false; m.userData.born = -9; return m; }); let wNext = 0;

  // ---------- piano ----------
  const keys = new Map(), piano = new THREE.Group(); scene.add(piano); let laneW = 1, span = [60, 72], look = LOOKS.inferno, song = null, first = 0;
  const colours = NAMES.map((_, i) => new THREE.Color(black(i) ? EMBER : BONE)), hot = colours.map((c, i) => c.clone().multiplyScalar(black(i) ? 1.7 : 1.05)), amber = new THREE.Color(AMBER), burning = amber.clone().multiplyScalar(1.5), red = new THREE.Color('#d0100c'), grey = new THREE.Color('#38312d'), chrome = new THREE.Color('#e6d8c0'), iron = new THREE.Color('#5a4a3e');
  const whiteGeo = (w, h, l) => { const g = new THREE.BoxGeometry(w, h, l); g.translate(0, -h / 2, l / 2); return g; };
  function setSong({ groups, beats = [], look: l = 'inferno' }) {
    song = { groups, beats }; first = 0; look = LOOKS[l] || LOOKS.inferno; U.a.value.set(look[0]); U.b.value.set(look[1]); U.sky.value.set(look[2]); scene.background = null; gl.setClearColor(look[2]);
    let lo = 127, hi = 0; for (const g of groups) for (const n of g.notes) { lo = Math.min(lo, n.pitch); hi = Math.max(hi, n.pitch); } if (hi < lo) [lo, hi] = [60, 72];
    const whites = () => { let c = 0; for (let p = lo; p <= hi; p++) if (!black(p)) c++; return c; };
    if (black(lo)) lo--; if (black(hi)) hi++;
    for (let i = 0; whites() < 10; i++) if (i % 2) { do lo--; while (black(lo)); } else { do hi++; while (black(hi)); }
    span = [lo, hi]; const n = whites(); laneW = HALF * 2 / n; U.count.value = n;
    for (const k of keys.values()) { piano.remove(k.mesh); k.mesh.geometry.dispose(); k.mesh.material.dispose(); } keys.clear();
    let i = 0;
    for (let p = lo; p <= hi; p++) {
      const b = black(p), x = -HALF + (b ? i : i + 0.5) * laneW, m = new THREE.Mesh(b ? whiteGeo(laneW * 0.62, 0.5, KEY * 0.6) : whiteGeo(laneW * 0.95, 0.4, KEY), new THREE.MeshStandardMaterial({ color: b ? '#0c0807' : '#bfb09a', roughness: b ? 0.25 : 0.35, metalness: b ? 0.3 : 0 }));
      m.position.set(x, b ? 0.26 : 0, 0.05); m.userData.p = p; piano.add(m); keys.set(p, { mesh: m, x, b, lane: b ? i - 0.5 : i, press: 0, glow: 0, lit: null }); if (!b) i++;
    }
  }
  const P = new THREE.Vector3(), V = new THREE.Vector3(), V2 = new THREE.Vector3(), E = new THREE.Euler(), Q = new THREE.Quaternion(), M = new THREE.Matrix4(), hide = m => { m.instanceMatrix.needsUpdate = m.instanceColor.needsUpdate = true; };
  let home = false, shake = 0, zoom = 0, W = 1, H = 1, ratio = 1, base = new THREE.Vector3(), aim = new THREE.Vector3();
  function view() {
    const asp = W / H, k = Math.min(1, Math.max(0, (asp - 0.55) / 1.1)); // 0 upright phone, 1 wide screen
    cam.aspect = asp; cam.fov = 66 - 14 * k; cam.updateProjectionMatrix();
    const near = (HALF + 0.55) / (Math.tan(cam.fov * Math.PI / 360) * asp), dist = Math.max(8.6, near * 0.98), up = 0.66 - 0.14 * k;
    base.set(0, dist * Math.sin(up) + 0.4, KEY * 0.5 + dist * Math.cos(up)); // tilt until the front of the piano sits near the bottom of the screen
    cam.position.copy(base); for (let z = -4; z > -40; z -= 0.5) { aim.set(0, 0, z); cam.lookAt(aim); cam.updateMatrixWorld(); if (P.set(0, -0.4, KEY).project(cam).y < -0.9 + 0.12 * (1 - k)) break; }
  }
  function resize(w, h, dpr) { if (!w || !h) return; W = w; H = h; ratio = dpr; gl.setPixelRatio(dpr); gl.setSize(w, h, false); comp.setPixelRatio(dpr); comp.setSize(w, h); bloom.resolution.set(w * dpr / 2, h * dpr / 2); U.px.value = dpr * Math.min(1.5, h / 600); view(); }

  function hit(pitch, grade, over) {
    const k = keys.get(pitch); if (!k) return; const c = amber, big = grade === 'perfect' ? 1.35 : grade === 'great' ? 1.1 : 0.85;
    flame(k.x, -0.15, Math.max(1.5, laneW * 2.3) * big, (over ? 4.6 : 3.3) * big, over ? 0.62 : 0.48, over ? [1, 0.55, 0.14] : null);
    sparks(k.x, 0.3, -0.2, over ? 26 : grade === 'perfect' ? 18 : 10, c, big);
    const w = waves[wNext++ % waves.length]; w.userData = { born: U.time.value, x: k.x }; w.material.color.copy(c).multiplyScalar(1.6); w.position.set(k.x, 0.06, -0.2);
    u12(pitch); k.glow = 1; shake = Math.max(shake, over ? 0.09 : 0.045); zoom = Math.max(zoom, 0.12);
  }
  const u12 = p => { const c = amber; U.petal.value[p % 12].set(c.r, c.g, c.b, 1.2); };
  const miss = () => { U.bad.value = 1; shake = Math.max(shake, 0.12); };
  function boom() { shake = 0.4; zoom = 0.6; for (const s of [-1, 1]) for (let i = 0; i < 4; i++) { flame(s * (HALF + 1), -2 - i * 5, 4.5, 9, 1.1); sparks(s * (HALF + 0.6), 0.4, -2 - i * 5, 28, amber, 1.5); } }

  // state: { t, dt, held:Set, lit:Map(pitch -> 11 next, 12 now, 13 wrong), over, heat 0-1, levels:Uint8Array|null, spb }
  function draw(s) {
    const dt = s.dt, u = U; u.time.value += dt; const T = u.time.value, ease = (v, to, r) => v + (to - v) * Math.min(1, dt * r);
    u.scroll.value = s.t * SPEED; u.over.value = ease(u.over.value, s.over ? 1 : 0, 5); u.heat.value = ease(u.heat.value, s.heat, 3); u.bad.value = Math.max(0, u.bad.value - dt * 3);
    // the beat, from the chart if it has one, otherwise from the sound
    let lvl = 0; if (s.levels) { for (let i = 1; i < 6; i++) lvl += s.levels[i]; lvl /= 1275; } u.bass.value = ease(u.bass.value, lvl, 16);
    let bi = 0; const B = song.beats; if (B.length) { let lo = 0, hi = B.length; while (lo < hi) { const m = lo + hi >> 1; if (B[m].t <= s.t) lo = m + 1; else hi = m; } bi = lo; }
    const last = B[bi - 1]; u.beat.value = last && s.t - last.t < 1 ? Math.exp(-(s.t - last.t) * 7) : B.length ? 0 : u.bass.value * 0.7;
    if (B.length && !s.levels) u.bass.value = u.beat.value * 0.8;
    for (let i = 0; i < 12; i++) { const x = B[bi - 1 + i]; u.beats.value[i] = x ? (x.t - s.t) * SPEED : -99; u.bars.value[i] = x && x.bar ? 1 : 0; }
    const drop = last && last.style === 'drop';
    { const d = sound.image.data; for (let i = 0; i < 128; i++) { d[i * 4] = s.wave ? s.wave[i] : 128 + 70 * (0.15 + u.beat.value) * Math.sin(i * 0.4 + T * 5) * Math.sin(i * 0.13 - T * 2); d[i * 4 + 1] = s.levels ? s.levels[i] : 60 + 90 * u.beat.value * Math.abs(Math.sin(i * 0.9 + T)); } sound.needsUpdate = true; }
    if ((vizTurn += dt) > 9 && u.beat.value > 0.5) { vizTurn = 0; u.kind.value++; } // a new movement every few bars
    drawWindow(dt);

    // notes
    let n = 0, r = 0, w = 0; const G = song.groups, wide = Math.min(1.35, laneW * 1.34);
    if (first && G[first - 1] && G[first - 1].t > s.t - 5) first = 0; while (G[first] && G[first].t < s.t - 5) first++;
    for (let gi = first; gi < G.length && n < MAX; gi++) {
      const g = G[gi], z = -(g.t - s.t) * SPEED; if (z < -LONG) break;
      for (const o of g.notes) {
        const k = keys.get(o.pitch); if (!k || n >= MAX) continue; const pc = o.pitch % 12, len = o.d >= HOLD ? o.d * SPEED : 0, holding = o.state === 1 && !o.drop && s.held.has(o.by ?? o.pitch);
        if (len && r < MAX && (o.state === 0 || holding || o.drop)) { const z0 = holding || o.drop ? Math.min(0, z) : z, l = Math.max(0, len + (z0 - z) * -1); if (l > 0.05 && z0 - l < 0) { M.makeScale(wide * (holding ? 1.02 : 0.9), 1, l).setPosition(k.x, 0.06, z0); trails.setMatrixAt(r, M); trails.setColorAt(r, o.drop ? grey : holding ? burning : colours[pc]); M.makeScale(wide * 1.15, 1, 1).setPosition(k.x, 0.06, z0 - l); ends.setMatrixAt(r, M); ends.setColorAt(r++, o.drop ? grey : chrome); if (!holding && !o.drop && l > 5) { M.makeScale(1, 1, 1).setPosition(k.x, 0.4, z0 - 2.4); words.setMatrixAt(w++, M); } if (holding && Math.random() < dt * 30) sparks(k.x, 0.2, -0.2, 2, amber, 0.7); if (holding) k.hold = T; } }
        if (o.state === 1 || z > 1.4) continue;
        const sc = wide * (k.b ? 0.82 : 1), y = 0.17 * sc + (k.b ? 0.12 : 0), bad = o.state === 2;
        M.makeScale(sc, sc, sc).setPosition(k.x, y, z); for (const m of [bases, tops, rings, labels]) m.setMatrixAt(n, M);
        bases.setColorAt(n, bad ? grey : colours[pc]); tops.setColorAt(n, bad ? grey : hot[pc]); rings.setColorAt(n, bad ? grey : k.b ? chrome : iron); labels.instanceColor.setX(n, pc); n++;
      }
    }
    for (const m of [bases, tops, rings, labels]) { m.count = n; hide(m); } trails.count = ends.count = r; hide(trails); hide(ends); words.count = w; hide(words);

    if (Math.random() < dt * 26) { const k = sNext++ % S, x = (Math.random() - 0.5) * 26; sPos.setXYZ(k, x, -3, -Math.random() * 34); sVel.setXYZ(k, (Math.random() - 0.5) * 2, 9 + Math.random() * 5, 0); sCol.setXYZ(k, 1, 0.42, 0.1); sBorn.setXY(k, T, 1.6 + Math.random()); for (const a of [sPos, sVel, sCol, sBorn]) a.needsUpdate = true; }
    // piano and the glow in front of each key
    const L = u.lanes.value.image.data; L.fill(0);
    for (const [p, k] of keys) {
      const down = s.held.has(p), lit = s.lit.get(p), m = k.mesh.material; k.press = ease(k.press, down ? 1 : 0, 28); k.glow = Math.max(0, k.glow - dt * 4);
      k.mesh.position.y = (k.b ? 0.26 : 0) - k.press * 0.14; const c = lit === 13 ? red : lit === 12 ? chrome : amber;
      m.emissive.copy(c); m.emissiveIntensity = Math.max(lit === undefined ? 0 : k.b ? 1.1 : 0.85, down ? 0.75 : 0, k.glow * 1.8);
      if (!k.b && (down || lit !== undefined || k.glow > 0)) { const o = k.lane * 4, v = Math.max(down ? 0.6 : 0, lit !== undefined ? 0.45 : 0, k.glow); L[o] = c.r * 255; L[o + 1] = c.g * 255; L[o + 2] = c.b * 255; L[o + 3] = v * 255; }
      if (k.hold === T && Math.random() < dt * 14) flame(k.x, -0.1, Math.max(1.1, laneW * 1.6), 2.4, 0.35);
    }
    u.lanes.value.needsUpdate = true;

    // fire: jets on the beat in a drop, rows along the rails when the streak is hot
    const jet = drop && last.bar ? Math.exp(-(s.t - last.t) * 2.2) * 1.3 : 0, jets = Math.max(jet, u.over.value * (0.75 + 0.25 * u.beat.value));
    for (let i = 0; i < SIDE; i++) { const q = peaks[i + (i >> 1) * 2 + 2]; setFlame(i, q.x, q.h - 5.4, q.z, 4.5, 11, jets, u.over.value > 0.5 ? [1, 0.42, 0.06] : null); }
    for (let i = 0; i < RAIL; i++) setFlame(SIDE + i, (i % 2 ? 1 : -1) * (HALF + 0.25), 0, -0.4 - (i >> 1) * 1.9, 1.7, 1.5 + 2 * u.heat.value + u.over.value * 1.2, Math.max(0, u.heat.value * 1.15 - (i >> 1) * 0.055) * (0.85 + 0.25 * u.beat.value), u.over.value > 0.5 ? [1, 0.42, 0.06] : null);
    let glow = jets * 8 + u.heat.value * 5;
    for (let i = FREE; i < F; i++) { const f = flames[i]; if (!f.on) continue; const k = (T - f.born) / f.life; if (k >= 1) { f.on = false; fPow.setX(i, 0); continue; } const p = Math.min(1, k * 9) * (1 - k) ** 0.8; setFlame(i, f.x, 0, f.z, f.w * (0.8 + k * 0.4), f.h * (0.55 + 0.6 * k), p, f.tint); glow += p * 5; }
    for (const x of [fPos, fSize, fPow, fTint]) x.needsUpdate = true; fireLight.intensity = ease(fireLight.intensity, Math.min(28, glow), 18);
    for (const w of waves) { const k = (T - w.userData.born) / 0.4; w.visible = k < 1; if (w.visible) { w.scale.setScalar(0.6 + k * 3.2); w.material.opacity = 1 - k; } }

    for (const { m, own } of mounts) { own.forEach((q, i) => {
      const v = s.levels ? s.levels[2 + q.j * 2] / 255 : 0.25 + 0.15 * Math.sin(T * 2 + q.j) + u.beat.value * 0.4;
      E.set(0, q.turn, q.lean * q.side); Q.setFromEuler(E); M.compose(V.set(q.x, -4.3, q.z), Q, V2.set(q.wide, q.h, q.wide)); m.setMatrixAt(i, M); m.instanceColor.setXYZ(i, v, q.side, (q.x * 7.3 % 1 + 1) % 1);
    }); m.instanceMatrix.needsUpdate = m.instanceColor.needsUpdate = true; }
    for (const q of u.petal.value) q.w = Math.max(0, q.w - dt * 1.6);
    for (const p of s.held) { const c = amber, q = u.petal.value[p % 12]; q.set(c.r, c.g, c.b, Math.max(q.w, 0.7)); }

    shake = Math.max(0, shake - dt * (0.3 + shake * 4)); zoom = Math.max(0, zoom - dt * 2.5);
    if (calm) shake = zoom = 0; const j = () => (Math.random() - 0.5) * 2 * shake; cam.position.set(base.x + j() + Math.sin(T * 0.4) * 0.12, base.y + j(), base.z - zoom * 0.35 - u.beat.value * 0.06); cam.lookAt(aim.x, aim.y, aim.z);
    if (home) { cam.position.set(Math.sin(T * 0.17) * 1.6, 5 + Math.sin(T * 0.23) * 0.5, 3); cam.lookAt(0, 12.5 - 22 * Math.min(1, H / W / 1.6), -72); } piano.visible = !home;
    bloom.strength = 0.26 + u.beat.value * 0.07 + u.over.value * 0.08; comp.render(dt);
  }
  const ray = new THREE.Raycaster(), floor = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
  function pick(x, y) { // screen point -> piano key. A tap anywhere low on the highway counts for its lane.
    ray.setFromCamera(new THREE.Vector2(x / W * 2 - 1, 1 - y / H * 2), cam); const h = ray.intersectObjects(piano.children)[0]; if (h) return h.object.userData.p;
    if (!ray.ray.intersectPlane(floor, P) || P.z < -9 || Math.abs(P.x) > HALF + 0.5) return null; let best = null, d = 1e9; for (const [p, k] of keys) if (!k.b && Math.abs(k.x - P.x) < d) { d = Math.abs(k.x - P.x); best = p; } return best;
  }
  return { // for the tests: bad pixels in the portal's picture, which would spread
    probe() { const b = new Uint16Array(VZ * VZ * 4); gl.readRenderTargetPixels(vizRT[vizI], 0, 0, VZ, VZ, b); let n = 0; for (const v of b) if ((v & 0x7c00) === 0x7c00) n++; return n; }, set home(v) { home = v; }, setSong, resize, draw, hit, miss, boom, pick, flame, get span() { return span; }, keyScreen(p) { const k = keys.get(p); if (!k) return null; P.set(k.x, 0.3, -0.5).project(cam); return { x: (P.x + 1) / 2 * W, y: (1 - P.y) / 2 * H }; } };
}
