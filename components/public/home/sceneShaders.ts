import * as THREE from 'three';

export const COPPER = '#f2a65a';
export const ROOM = '#07140f';

const NOISE = /* glsl */ `
float h31(vec3 p){p=fract(p*.1031);p+=dot(p,p.zyx+31.32);return fract((p.x+p.y)*p.z);}
float n3(vec3 p){vec3 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);
 return mix(mix(mix(h31(i),h31(i+vec3(1,0,0)),f.x),mix(h31(i+vec3(0,1,0)),h31(i+vec3(1,1,0)),f.x),f.y),
            mix(mix(h31(i+vec3(0,0,1)),h31(i+vec3(1,0,1)),f.x),mix(h31(i+vec3(0,1,1)),h31(i+vec3(1,1,1)),f.x),f.y),f.z);}
`;
/** Atın hangi sırayla noktalara ayrılacağı: sırt ve yeleden başlar, burunda biter. */
const KNIGHT_CUT = /* glsl */ `
float knightCut(vec3 p){return p.y*.34-p.x*1.05+(n3(p*9.)-.5)*.42+(n3(p*26.)-.5)*.2;}
float knightEdge(float d){return mix(.4,-1.15,d);}
`;

type Uniforms = Record<string, THREE.IUniform>;

function patch(mat: THREE.Material, uniforms: Uniforms, varying: string, head: string, cut: string) {
  mat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vCut;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>\nvCut=${varying};`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\nvarying vec3 vCut;\n${NOISE}${head}\nfloat gEdge;`)
      .replace('#include <clipping_planes_fragment>', `#include <clipping_planes_fragment>\n${cut}`)
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance+=vec3(1.,.5,.16)*gEdge*2.4;');
  };
  mat.customProgramCacheKey = () => head + cut;
  return mat;
}

/** Noktalara ayrılırken kenarı kor gibi yanan at malzemesi. */
export const dissolveKnight = <T extends THREE.Material>(mat: T, u: Uniforms) =>
  patch(
    mat,
    u,
    'position',
    `uniform float uCut;${KNIGHT_CUT}`,
    'float kd=knightEdge(uCut)-knightCut(vCut); if(kd<0.) discard; gEdge=1.-smoothstep(0.,.055,kd);',
  ) as T;

/** Taşlar: ilk beliriş aşağıdan yukarı, tarama bölümünde soldan sağa silinip yeniden kurulur. */
export const scanPiece = <T extends THREE.Material>(mat: T, u: Uniforms) =>
  patch(
    mat,
    u,
    '(modelMatrix*vec4(position,1.)).xyz',
    'uniform float uReveal,uErase,uBuild;',
    `float ry=uReveal*2.6-vCut.y-n3(vCut*7.)*.35;
     float side=max(vCut.x-uErase,uBuild-vCut.x)-(n3(vCut*11.)-.5)*.16;
     float pd=min(ry,side); if(pd<0.) discard; gEdge=1.-smoothstep(0.,.07,pd);`,
  ) as T;

export const swarmMaterial = (u: Uniforms) =>
  new THREE.ShaderMaterial({
    uniforms: u,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    vertexShader: /* glsl */ `
      attribute vec3 aTo; attribute float aSeed;
      uniform float uCut,uFly,uFade,uTime,uSize; uniform mat4 uKnight;
      varying float vA; varying float vHot;
      ${NOISE}${KNIGHT_CUT}
      void main(){
        float loose=knightCut(position)-knightEdge(uCut);
        vec3 a=(uKnight*vec4(position,1.)).xyz;
        float idle=smoothstep(0.,.5,loose);
        float cyc=fract(uTime*.07+aSeed);
        vec3 drift=vec3(n3(a*.8+uTime*.12)-.5,n3(a*.8+9.+uTime*.1)-.2,n3(a*.8+21.)-.5);
        a+=idle*(drift*1.3+vec3(1.1,.9,-.4)*cyc*step(aSeed,.5)*(1.-uFly));
        float e=clamp(uFly*1.7-aSeed*.7,0.,1.); e=e*e*(3.-2.*e);
        float arc=sin(e*3.14159);
        vec3 p=mix(a,aTo,e);
        float ang=arc*(1.1+aSeed*1.2); mat2 r=mat2(cos(ang),-sin(ang),sin(ang),cos(ang));
        p.xz=mix(p.xz,r*p.xz*(1.+aSeed*.5),arc*.55);
        p.y+=arc*(.6+aSeed*2.2);
        vec4 mv=viewMatrix*vec4(p,1.);
        gl_Position=projectionMatrix*mv;
        float on=smoothstep(-.02,.03,loose);
        vA=on*(1.-uFade)*(1.-cyc*.75*step(aSeed,.5)*(1.-step(.01,uFly)));
        vHot=fract(aSeed*17.);
        gl_PointSize=uSize*(.55+vHot*.9)/-mv.z*mix(1.,.8,e);
      }`,
    fragmentShader: /* glsl */ `
      varying float vA; varying float vHot;
      void main(){
        float d=length(gl_PointCoord-.5); if(d>.5||vA<.01) discard;
        vec3 c=mix(vec3(.95,.52,.2),vec3(1.,.9,.72),step(.62,vHot));
        gl_FragColor=vec4(c*(1.-smoothstep(.12,.5,d)),vA*.85);
        #include <colorspace_fragment>
      }`,
  });

/** Bakır yol: durağan metal tonu ve üstünden akan sinyal. */
export const traceMaterial = (u: Uniforms) =>
  new THREE.ShaderMaterial({
    uniforms: u,
    transparent: true,
    vertexShader: /* glsl */ `
      attribute float aDist,aSeed; varying float vD,vS,vFar;
      void main(){vD=aDist;vS=aSeed;vFar=length(position.xz);gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
    fragmentShader: /* glsl */ `
      uniform float uTime,uPower; varying float vD,vS,vFar;
      void main(){
        float head=fract(vD*.055-uTime*.16+vS);
        float pulse=pow(1.-head,18.)*uPower;
        float far=1.-smoothstep(7.,17.,vFar);
        vec3 c=vec3(.42,.235,.11)+vec3(1.,.62,.28)*pulse*1.5;
        gl_FragColor=vec4(c,far*(.75+pulse));
        #include <colorspace_fragment>
      }`,
  });

const growVertex = /* glsl */ `
  attribute vec3 aColor; attribute float aT; varying vec3 vC; varying float vT; uniform float uSize;
  void main(){vC=aColor;vT=aT;vec4 mv=modelViewMatrix*vec4(position,1.);gl_Position=projectionMatrix*mv;gl_PointSize=uSize/-mv.z;}`;

export const treeLineMaterial = (u: Uniforms) =>
  new THREE.ShaderMaterial({
    uniforms: u,
    transparent: true,
    depthWrite: false,
    vertexShader: growVertex,
    fragmentShader: /* glsl */ `
      uniform float uGrow,uShow; varying vec3 vC; varying float vT;
      void main(){ if(vT>uGrow) discard; gl_FragColor=vec4(vC,uShow*mix(.75,.3,(vT-.5)*2.)); 
        #include <colorspace_fragment>
      }`,
  });

export const treeTipMaterial = (u: Uniforms) =>
  new THREE.ShaderMaterial({
    uniforms: u,
    transparent: true,
    depthWrite: false,
    vertexShader: growVertex,
    fragmentShader: /* glsl */ `
      uniform float uGrow,uShow; varying vec3 vC; varying float vT;
      void main(){ float d=length(gl_PointCoord-.5); if(vT>uGrow||d>.5) discard;
        gl_FragColor=vec4(vC,uShow*(1.-smoothstep(.3,.5,d)));
        #include <colorspace_fragment>
      }`,
  });

export const scanSheetMaterial = (u: Uniforms) =>
  new THREE.ShaderMaterial({
    uniforms: u,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    vertexShader: 'varying vec2 vUv;void main(){vUv=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
    fragmentShader: /* glsl */ `
      uniform float uShow; varying vec2 vUv;
      void main(){
        float low=exp(-vUv.y*26.)*1.6+pow(1.-vUv.y,2.5)*.32;
        float grid=step(.94,fract(vUv.x*32.))*.12*(1.-vUv.y);
        gl_FragColor=vec4(vec3(1.,.6,.26)*(low+grid),uShow);
      }`,
  });
