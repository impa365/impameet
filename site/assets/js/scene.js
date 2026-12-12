/* IMPA Meet | cena 3D de fundo (Three.js r170, MIT).
 * Decolagem em warp, planeta com atmosfera, nebulosas e a "sala" orbital:
 * pessoas (esferas azuis) e agentes de IA (anéis ≠ turquesa/violeta) passando a vez.
 * O roteiro segue o comportamento documentado em docs/agents.md. É uma ilustração. */
import * as THREE from "../vendor/three.module.min.js";

const canvas = document.getElementById("cosmos");
const reduzir = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
const celular = window.matchMedia("(max-width: 860px)").matches;

let renderer;
try {
  renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: "high-performance" });
} catch (e) {
  document.documentElement.classList.add("sem-webgl");
  throw e;
}
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, celular ? 1.5 : 1.75));
renderer.setClearColor(0x02030a, 1);
document.documentElement.classList.add("com-webgl");

const cena = new THREE.Scene();
cena.fog = new THREE.FogExp2(0x02030a, 0.0065);
const camera = new THREE.PerspectiveCamera(55, 1, 0.1, 900);

const CIANO = new THREE.Color("#22d3ee");
const AZUL = new THREE.Color("#4da3ff");
const VIOLETA = new THREE.Color("#a78bfa");
const TURQ = new THREE.Color("#2dd4bf");

/* ---------- textura de brilho (gerada, sem arquivo) ---------- */
function texturaBrilho(cor, nucleo = 0.18) {
  const c = document.createElement("canvas");
  c.width = c.height = 128;
  const g = c.getContext("2d");
  const r = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  r.addColorStop(0, "rgba(255,255,255,1)");
  r.addColorStop(nucleo, cor);
  r.addColorStop(1, "rgba(0,0,0,0)");
  g.fillStyle = r;
  g.fillRect(0, 0, 128, 128);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
const brilhoCiano = texturaBrilho("rgba(34,211,238,0.55)");
const brilhoAzul = texturaBrilho("rgba(77,163,255,0.55)");
const brilhoTurq = texturaBrilho("rgba(45,212,191,0.6)");
const brilhoViol = texturaBrilho("rgba(167,139,250,0.55)");
const brilhoBranco = texturaBrilho("rgba(234,242,255,0.5)", 0.12);

function sprite(tex, escala, opacidade = 1) {
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, opacity: opacidade, depthWrite: false, blending: THREE.AdditiveBlending }));
  s.scale.setScalar(escala);
  return s;
}

/* ---------- estrelas ---------- */
const N_ESTRELAS = celular ? 2600 : 6000;
const posE = new Float32Array(N_ESTRELAS * 3);
const corE = new Float32Array(N_ESTRELAS * 3);
const tamE = new Float32Array(N_ESTRELAS);
const fase = new Float32Array(N_ESTRELAS);
const paleta = [new THREE.Color("#ffffff"), new THREE.Color("#cfe6ff"), CIANO, VIOLETA, new THREE.Color("#fde7c8")];
for (let i = 0; i < N_ESTRELAS; i++) {
  const r = 120 + Math.random() * 380;
  const t = Math.random() * Math.PI * 2;
  const p = Math.acos(2 * Math.random() - 1);
  posE.set([r * Math.sin(p) * Math.cos(t), r * Math.sin(p) * Math.sin(t), r * Math.cos(p)], i * 3);
  const c = paleta[Math.random() < 0.72 ? (Math.random() < 0.6 ? 0 : 1) : 2 + Math.floor(Math.random() * 3)];
  corE.set([c.r, c.g, c.b], i * 3);
  tamE[i] = Math.random() < 0.03 ? 3.2 + Math.random() * 2 : 0.8 + Math.random() * 1.6;
  fase[i] = Math.random() * 6.28;
}
const geoE = new THREE.BufferGeometry();
geoE.setAttribute("position", new THREE.BufferAttribute(posE, 3));
geoE.setAttribute("color", new THREE.BufferAttribute(corE, 3));
geoE.setAttribute("tamanho", new THREE.BufferAttribute(tamE, 1));
geoE.setAttribute("fase", new THREE.BufferAttribute(fase, 1));
const matE = new THREE.ShaderMaterial({
  uniforms: { uTempo: { value: 0 }, uPx: { value: renderer.getPixelRatio() } },
  vertexShader: `
    attribute float tamanho; attribute float fase; varying vec3 vCor; varying float vBrilho;
    uniform float uTempo; uniform float uPx;
    void main(){
      vCor = color;
      vBrilho = 0.55 + 0.45 * sin(uTempo * 1.3 + fase);
      vec4 mv = modelViewMatrix * vec4(position, 1.0);
      gl_PointSize = tamanho * uPx * (260.0 / -mv.z);
      gl_Position = projectionMatrix * mv;
    }`,
  fragmentShader: `
    varying vec3 vCor; varying float vBrilho;
    void main(){
      float d = length(gl_PointCoord - 0.5);
      float a = smoothstep(0.5, 0.0, d);
      gl_FragColor = vec4(vCor * (0.6 + vBrilho), a * vBrilho);
    }`,
  vertexColors: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
});
const estrelas = new THREE.Points(geoE, matE);
cena.add(estrelas);

/* ---------- warp da decolagem ---------- */
const N_WARP = celular ? 260 : 520;
const posW = new Float32Array(N_WARP * 6);
const velW = new Float32Array(N_WARP);
function reposicionar(i, z) {
  const a = Math.random() * Math.PI * 2, r = 4 + Math.random() * 36;
  const x = Math.cos(a) * r, y = Math.sin(a) * r;
  posW.set([x, y, z, x, y, z - 6], i * 6);
  velW[i] = 0.6 + Math.random() * 1.4;
}
for (let i = 0; i < N_WARP; i++) reposicionar(i, -40 - Math.random() * 260);
const geoW = new THREE.BufferGeometry();
geoW.setAttribute("position", new THREE.BufferAttribute(posW, 3));
const matW = new THREE.LineBasicMaterial({ color: 0x9fe8ff, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false });
const warp = new THREE.LineSegments(geoW, matW);
cena.add(warp);

/* ---------- nebulosas ---------- */
const nebulosas = new THREE.Group();
[[brilhoViol, -70, 30, -220, 260, 0.35], [brilhoCiano, 120, -40, -260, 300, 0.22], [brilhoAzul, 30, 90, -300, 260, 0.2], [brilhoViol, 160, 70, -200, 180, 0.18]].forEach(([t, x, y, z, s, o]) => {
  const n = sprite(t, s, o); n.position.set(x, y, z); nebulosas.add(n);
});
cena.add(nebulosas);

/* ---------- planeta ---------- */
const NOISE = `
vec3 mod289(vec3 x){return x-floor(x*(1.0/289.0))*289.0;}
vec4 mod289(vec4 x){return x-floor(x*(1.0/289.0))*289.0;}
vec4 permute(vec4 x){return mod289(((x*34.0)+1.0)*x);}
vec4 taylorInvSqrt(vec4 r){return 1.79284291400159-0.85373472095314*r;}
float snoise(vec3 v){
  const vec2 C=vec2(1.0/6.0,1.0/3.0); const vec4 D=vec4(0.0,0.5,1.0,2.0);
  vec3 i=floor(v+dot(v,C.yyy)); vec3 x0=v-i+dot(i,C.xxx);
  vec3 g=step(x0.yzx,x0.xyz); vec3 l=1.0-g; vec3 i1=min(g.xyz,l.zxy); vec3 i2=max(g.xyz,l.zxy);
  vec3 x1=x0-i1+C.xxx; vec3 x2=x0-i2+C.yyy; vec3 x3=x0-D.yyy; i=mod289(i);
  vec4 p=permute(permute(permute(i.z+vec4(0.0,i1.z,i2.z,1.0))+i.y+vec4(0.0,i1.y,i2.y,1.0))+i.x+vec4(0.0,i1.x,i2.x,1.0));
  float n_=0.142857142857; vec3 ns=n_*D.wyz-D.xzx; vec4 j=p-49.0*floor(p*ns.z*ns.z);
  vec4 x_=floor(j*ns.z); vec4 y_=floor(j-7.0*x_); vec4 x=x_*ns.x+ns.yyyy; vec4 y=y_*ns.x+ns.yyyy; vec4 h=1.0-abs(x)-abs(y);
  vec4 b0=vec4(x.xy,y.xy); vec4 b1=vec4(x.zw,y.zw); vec4 s0=floor(b0)*2.0+1.0; vec4 s1=floor(b1)*2.0+1.0; vec4 sh=-step(h,vec4(0.0));
  vec4 a0=b0.xzyw+s0.xzyw*sh.xxyy; vec4 a1=b1.xzyw+s1.xzyw*sh.zzww;
  vec3 p0=vec3(a0.xy,h.x); vec3 p1=vec3(a0.zw,h.y); vec3 p2=vec3(a1.xy,h.z); vec3 p3=vec3(a1.zw,h.w);
  vec4 norm=taylorInvSqrt(vec4(dot(p0,p0),dot(p1,p1),dot(p2,p2),dot(p3,p3))); p0*=norm.x; p1*=norm.y; p2*=norm.z; p3*=norm.w;
  vec4 m=max(0.6-vec4(dot(x0,x0),dot(x1,x1),dot(x2,x2),dot(x3,x3)),0.0); m=m*m;
  return 42.0*dot(m*m,vec4(dot(p0,x0),dot(p1,x1),dot(p2,x2),dot(p3,x3)));
}`;
const planeta = new THREE.Group();
const luzDir = new THREE.Vector3(-0.6, 0.55, 0.6).normalize();
const matP = new THREE.ShaderMaterial({
  uniforms: { uTempo: { value: 0 }, uLuz: { value: luzDir } },
  vertexShader: `varying vec3 vN; varying vec3 vP; varying vec3 vV;
    void main(){ vN = normalize(normalMatrix * normal); vP = position; vec4 mv = modelViewMatrix * vec4(position,1.0); vV = normalize(-mv.xyz); gl_Position = projectionMatrix * mv; }`,
  fragmentShader: NOISE + `
    uniform float uTempo; uniform vec3 uLuz; varying vec3 vN; varying vec3 vP; varying vec3 vV;
    void main(){
      vec3 p = normalize(vP);
      float n = snoise(p * 2.2 + vec3(uTempo*0.01,0.0,0.0)) * 0.6 + snoise(p * 5.0) * 0.3 + snoise(p * 11.0) * 0.1;
      float terra = smoothstep(0.05, 0.12, n);
      float luz = clamp(dot(vN, normalize((viewMatrix * vec4(uLuz,0.0)).xyz)), 0.0, 1.0);
      vec3 oceano = mix(vec3(0.01,0.03,0.09), vec3(0.03,0.12,0.28), luz);
      vec3 solo = mix(vec3(0.02,0.04,0.06), vec3(0.10,0.22,0.30), luz);
      vec3 cor = mix(oceano, solo, terra);
      float cidades = terra * smoothstep(0.55, 0.85, snoise(p * 38.0)) * (1.0 - smoothstep(0.0, 0.25, luz));
      cor += vec3(1.0, 0.72, 0.38) * cidades * 1.2;
      float nuvens = smoothstep(0.35, 0.8, snoise(p * 3.4 + vec3(0.0, uTempo*0.02, 0.0)));
      cor = mix(cor, vec3(0.75,0.85,1.0) * (0.15 + luz), nuvens * 0.35);
      float rim = pow(1.0 - max(dot(vN, vV), 0.0), 3.0);
      cor += mix(vec3(0.13,0.83,0.93), vec3(0.65,0.55,0.98), 0.5 + 0.5 * vN.y) * rim * 0.9;
      gl_FragColor = vec4(cor, 1.0);
    }`,
});
const esfera = new THREE.Mesh(new THREE.SphereGeometry(26, 96, 96), matP);
planeta.add(esfera);
const matAtm = new THREE.ShaderMaterial({
  uniforms: { uForca: { value: 1 } },
  vertexShader: `varying vec3 vN; varying vec3 vV; void main(){ vN = normalize(normalMatrix*normal); vec4 mv = modelViewMatrix*vec4(position,1.0); vV = normalize(-mv.xyz); gl_Position = projectionMatrix*mv; }`,
  fragmentShader: `uniform float uForca; varying vec3 vN; varying vec3 vV; void main(){ float i = pow(0.72 - dot(vN, vV), 3.2); vec3 c = mix(vec3(0.13,0.83,0.93), vec3(0.6,0.5,1.0), 0.45); gl_FragColor = vec4(c, 1.0) * i * 2.2 * uForca; }`,
  side: THREE.BackSide, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false,
});
planeta.add(new THREE.Mesh(new THREE.SphereGeometry(30.5, 64, 64), matAtm));
cena.add(planeta);

/* ---------- a sala orbital ---------- */
const sala = new THREE.Group();
cena.add(sala);
const inclinacao = new THREE.Group();
inclinacao.rotation.set(-1.08, 0, 0.22);
sala.add(inclinacao);

const RAIOS = [3.2, 5.2, 7.2];
RAIOS.forEach((r, i) => {
  const pts = [];
  for (let k = 0; k <= 160; k++) { const a = (k / 160) * Math.PI * 2; pts.push(new THREE.Vector3(Math.cos(a) * r, Math.sin(a) * r, 0)); }
  const l = new THREE.LineLoop(new THREE.BufferGeometry().setFromPoints(pts), new THREE.LineBasicMaterial({ color: i === 1 ? CIANO : 0x4f6aa8, transparent: true, opacity: i === 1 ? 0.55 : 0.3, blending: THREE.AdditiveBlending }));
  inclinacao.add(l);
});
/* marcas de graduação no anel externo */
const ticks = [];
for (let g = 0; g < 360; g += 5) {
  const a = (g / 180) * Math.PI, r1 = g % 45 === 0 ? 8.0 : 8.25, r2 = 8.55;
  ticks.push(new THREE.Vector3(Math.cos(a) * r1, Math.sin(a) * r1, 0), new THREE.Vector3(Math.cos(a) * r2, Math.sin(a) * r2, 0));
}
inclinacao.add(new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints(ticks), new THREE.LineBasicMaterial({ color: 0x6f86aa, transparent: true, opacity: 0.45 })));

/* núcleo */
const nucleo = new THREE.Group();
const ico = new THREE.Mesh(new THREE.IcosahedronGeometry(0.9, 1), new THREE.MeshBasicMaterial({ color: CIANO, wireframe: true, transparent: true, opacity: 0.7 }));
nucleo.add(ico, sprite(brilhoCiano, 6, 0.9), sprite(brilhoBranco, 1.6, 1));
sala.add(nucleo);

/* corpos: pessoas e agentes */
function corpoPessoa() {
  const g = new THREE.Group();
  g.add(new THREE.Mesh(new THREE.SphereGeometry(0.34, 24, 24), new THREE.MeshBasicMaterial({ color: AZUL })));
  const h = sprite(brilhoAzul, 2.2, 0.8); g.add(h); g.userData.halo = h;
  return g;
}
function corpoAgente(cor, brilho) {
  const g = new THREE.Group();
  const anel = new THREE.Mesh(new THREE.TorusGeometry(0.46, 0.09, 12, 48), new THREE.MeshBasicMaterial({ color: cor }));
  const barra = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.72, 0.1), new THREE.MeshBasicMaterial({ color: cor }));
  barra.rotation.z = -Math.PI / 4;
  const giro = new THREE.Group(); giro.add(anel, barra); g.add(giro); g.userData.giro = giro;
  const h = sprite(brilho, 2.8, 0.85); g.add(h); g.userData.halo = h;
  return g;
}
const corpos = {
  ana: { obj: corpoPessoa(), raio: 5.2, ang: 0.6, vel: 0.11 },
  bruno: { obj: corpoPessoa(), raio: 7.2, ang: 2.2, vel: 0.07 },
  carla: { obj: corpoPessoa(), raio: 7.2, ang: 4.6, vel: 0.07 },
  kaiser: { obj: corpoAgente(TURQ, brilhoTurq), raio: 3.2, ang: 3.4, vel: -0.16 },
  lia: { obj: corpoAgente(VIOLETA, brilhoViol), raio: 5.2, ang: 3.9, vel: 0.11 },
};
Object.values(corpos).forEach((c) => inclinacao.add(c.obj));

/* feixe da passagem de vez */
const N_FEIXE = 48;
const geoF = new THREE.BufferGeometry();
geoF.setAttribute("position", new THREE.BufferAttribute(new Float32Array(N_FEIXE * 3), 3));
const matF = new THREE.LineBasicMaterial({ color: CIANO, transparent: true, opacity: 0.95, blending: THREE.AdditiveBlending, depthWrite: false });
const feixe = new THREE.Line(geoF, matF);
inclinacao.add(feixe);
const pulso = sprite(brilhoBranco, 1.6, 1);
inclinacao.add(pulso);

const roteiro = [
  { de: "ana", para: "kaiser", falando: "Ana", tipoDe: "pessoa", alvo: "Kaiser", tipoAlvo: "agente", fala: "Kaiser, pode resumir os números da semana?", regra: "O agente responde quando chamam o nome dele." },
  { de: "kaiser", para: "lia", falando: "Kaiser", tipoDe: "agente", alvo: "Lia", tipoAlvo: "agente", fala: "Resumo pronto. Lia, você mostra o painel?", regra: "Com mais de um agente, um passa a vez para o outro." },
  { de: "lia", para: "ana", falando: "Lia", tipoDe: "agente", alvo: "Ana", tipoAlvo: "pessoa", fala: "Mostro sim. Compartilhando a tela agora.", regra: "O agente compartilha a tela com um navegador próprio." },
  { de: "ana", para: "bruno", falando: "Ana", tipoDe: "pessoa", alvo: "Bruno", tipoAlvo: "pessoa", fala: "Perfeito. Bruno, registra a decisão no quadro.", regra: "Decisões e tarefas vão para o quadro de trabalho ao vivo." },
];
const DUR = 4.8;
let passo = 0, inicioPasso = 0;
function anunciar() { window.dispatchEvent(new CustomEvent("impa:turno", { detail: roteiro[passo] })); }

/* ---------- câmera, layout e rolagem ---------- */
let largura = 1, altura = 1;
const alvoMouse = new THREE.Vector2(), mouse = new THREE.Vector2();
let rolagem = 0, rolagemSuave = 0, escalaSala = 1;
function layout() {
  largura = window.innerWidth; altura = window.innerHeight;
  renderer.setSize(largura, altura, false);
  camera.aspect = largura / altura;
  camera.updateProjectionMatrix();
}
function posicionarSala() {
  const largo = largura > 1100;
  sala.position.set(largo ? 9.5 : 0, largo ? 0.4 : largura > 760 ? 2.5 : 4.6, 0);
  escalaSala = largo ? 1 : largura > 700 ? 0.85 : 0.62;
  sala.scale.setScalar(escalaSala);
}
window.addEventListener("resize", () => { layout(); posicionarSala(); });
window.addEventListener("pointermove", (e) => { alvoMouse.set(e.clientX / largura - 0.5, e.clientY / altura - 0.5); }, { passive: true });
window.addEventListener("scroll", () => { rolagem = window.scrollY / Math.max(1, document.documentElement.scrollHeight - altura); }, { passive: true });
layout(); posicionarSala();

const relogio = new THREE.Clock();
const DECOLAGEM = reduzir ? 0 : 2.8;
const tmp = new THREE.Vector3(), a = new THREE.Vector3(), b = new THREE.Vector3(), ctrl = new THREE.Vector3();
function posCorpo(c, alvo) { return alvo.set(Math.cos(c.ang) * c.raio, Math.sin(c.ang) * c.raio, 0); }
const suave = (t) => 1 - Math.pow(1 - t, 4);

function quadro() {
  const dt = Math.min(relogio.getDelta(), 0.05);
  const t = relogio.elapsedTime;
  matE.uniforms.uTempo.value = t;
  matP.uniforms.uTempo.value = t;

  /* decolagem: câmera vem de longe com rastros de warp */
  const pDec = DECOLAGEM ? Math.min(t / DECOLAGEM, 1) : 1;
  const k = suave(pDec);
  matW.opacity = DECOLAGEM ? Math.max(0, 1 - pDec * 1.15) * 0.9 : 0;
  if (matW.opacity > 0) {
    const pos = geoW.attributes.position.array;
    for (let i = 0; i < N_WARP; i++) {
      const v = velW[i] * (1 - k) * 260 * dt + 0.2;
      pos[i * 6 + 2] += v; pos[i * 6 + 5] += v;
      pos[i * 6 + 5] = pos[i * 6 + 2] - (6 + (1 - k) * 30);
      if (pos[i * 6 + 2] > 20) reposicionar(i, -260);
    }
    geoW.attributes.position.needsUpdate = true;
  }
  warp.visible = matW.opacity > 0.01;

  /* rolagem: a câmera desce em direção ao planeta e contorna a sala */
  rolagemSuave += (rolagem - rolagemSuave) * 0.06;
  mouse.lerp(alvoMouse, 0.05);
  const r = rolagemSuave;
  const zBase = THREE.MathUtils.lerp(120, 22, k);
  camera.position.set(Math.sin(r * Math.PI * 1.2) * 6 + mouse.x * 2.4, -r * 22 - mouse.y * 1.6, zBase - r * 4);
  camera.fov = THREE.MathUtils.lerp(75, 55, k); camera.updateProjectionMatrix();
  camera.lookAt(sala.position.x * (1 - r) * 0.35, -r * 26, 0);

  planeta.position.set(-34 + r * 30, -46 - r * 6, -40);
  esfera.rotation.y = t * 0.025;
  estrelas.rotation.y = t * 0.004 + r * 0.6;
  nebulosas.rotation.z = t * 0.003;

  /* sala */
  sala.rotation.y = r * 1.4;
  /* depois do herói: a sala recolhe e o planeta fica mais discreto atrás do texto */
  const saida = THREE.MathUtils.clamp(window.scrollY / Math.max(1, altura * 0.9), 0, 1);
  sala.scale.setScalar(escalaSala * (1 - saida * 0.55));
  sala.visible = saida < 0.98;
  matAtm.uniforms.uForca.value = 1 - saida * 0.55;

  ico.rotation.x = t * 0.3; ico.rotation.y = t * 0.4;

  if (!reduzir) Object.values(corpos).forEach((c) => { c.ang += c.vel * dt; });
  Object.values(corpos).forEach((c) => {
    posCorpo(c, c.obj.position);
    c.obj.lookAt(camera.position);
    if (c.obj.userData.giro) c.obj.userData.giro.rotation.z = t * 0.6;
  });

  if (!reduzir && t - inicioPasso > DUR) { passo = (passo + 1) % roteiro.length; inicioPasso = t; anunciar(); }
  const st = roteiro[passo];
  const prog = reduzir ? 0.9 : Math.min((t - inicioPasso) / DUR, 1);
  posCorpo(corpos[st.de], a); posCorpo(corpos[st.para], b);
  ctrl.copy(a).add(b).multiplyScalar(0.25); ctrl.z = 2.4;
  const vis = THREE.MathUtils.clamp((prog - 0.15) / 0.45, 0, 1);
  const arr = geoF.attributes.position.array;
  for (let i = 0; i < N_FEIXE; i++) {
    const u = Math.min(i / (N_FEIXE - 1), vis), w = 1 - u;
    tmp.set(w * w * a.x + 2 * w * u * ctrl.x + u * u * b.x, w * w * a.y + 2 * w * u * ctrl.y + u * u * b.y, w * w * a.z + 2 * w * u * ctrl.z + u * u * b.z);
    arr.set([tmp.x, tmp.y, tmp.z], i * 3);
  }
  geoF.attributes.position.needsUpdate = true;
  matF.color.copy(st.tipoDe === "agente" ? (st.de === "lia" ? VIOLETA : TURQ) : AZUL);
  matF.opacity = 0.95 * (prog > 0.9 ? (1 - prog) * 10 : 1);
  pulso.position.copy(tmp);
  pulso.material.opacity = vis > 0 && vis < 1 ? 1 : 0;
  Object.entries(corpos).forEach(([id, c]) => {
    const ativo = id === st.de || (id === st.para && prog > 0.6);
    const h = c.obj.userData.halo;
    h.material.opacity = ativo ? 0.9 + 0.1 * Math.sin(t * 8) : 0.35;
    h.scale.setScalar((c.obj.userData.giro ? 2.8 : 2.2) * (ativo ? 1.6 + 0.15 * Math.sin(t * 6) : 1));
  });

  renderer.render(cena, camera);
}

let rodando = false;
function laco() { if (!rodando) return; quadro(); requestAnimationFrame(laco); }
function iniciar() { if (!rodando) { rodando = true; relogio.getDelta(); requestAnimationFrame(laco); } }
function parar() { rodando = false; }
document.addEventListener("visibilitychange", () => (document.hidden ? parar() : iniciar()));

anunciar();
if (reduzir) {
  relogio.start(); quadro();
  window.addEventListener("resize", () => quadro());
  window.addEventListener("scroll", () => requestAnimationFrame(quadro), { passive: true });
} else {
  iniciar();
}
window.__impaCena = { quadro };
