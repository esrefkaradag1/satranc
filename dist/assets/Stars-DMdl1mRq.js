import{_ as S}from"./extends-CF3RwP-h.js";import{r as e}from"./index-BYUhQRZi.js";import{S as z,U as E,b as G,M as T,R as D,e as I,u as b,P as U,V as g,B as V,c as y,A as R,d as B}from"./react-three-fiber.esm-SRa4HSXL.js";function W(o,n,r,c){var i;return i=class extends z{constructor(f){super({vertexShader:n,fragmentShader:r,...f});for(const t in o)this.uniforms[t]=new E(o[t]),Object.defineProperty(this,t,{get(){return this.uniforms[t].value},set(m){this.uniforms[t].value=m}});this.uniforms=G.clone(this.uniforms)}},i.key=T.generateUUID(),i}const H=()=>parseInt(D.replace(/\D+/g,"")),_=H(),N=W({cellSize:.5,sectionSize:1,fadeDistance:100,fadeStrength:1,fadeFrom:1,cellThickness:.5,sectionThickness:1,cellColor:new y,sectionColor:new y,infiniteGrid:!1,followCamera:!1,worldCamProjPosition:new g,worldPlanePosition:new g},`
    varying vec3 localPosition;
    varying vec4 worldPosition;

    uniform vec3 worldCamProjPosition;
    uniform vec3 worldPlanePosition;
    uniform float fadeDistance;
    uniform bool infiniteGrid;
    uniform bool followCamera;

    void main() {
      localPosition = position.xzy;
      if (infiniteGrid) localPosition *= 1.0 + fadeDistance;
      
      worldPosition = modelMatrix * vec4(localPosition, 1.0);
      if (followCamera) {
        worldPosition.xyz += (worldCamProjPosition - worldPlanePosition);
        localPosition = (inverse(modelMatrix) * worldPosition).xyz;
      }

      gl_Position = projectionMatrix * viewMatrix * worldPosition;
    }
  `,`
    varying vec3 localPosition;
    varying vec4 worldPosition;

    uniform vec3 worldCamProjPosition;
    uniform float cellSize;
    uniform float sectionSize;
    uniform vec3 cellColor;
    uniform vec3 sectionColor;
    uniform float fadeDistance;
    uniform float fadeStrength;
    uniform float fadeFrom;
    uniform float cellThickness;
    uniform float sectionThickness;

    float getGrid(float size, float thickness) {
      vec2 r = localPosition.xz / size;
      vec2 grid = abs(fract(r - 0.5) - 0.5) / fwidth(r);
      float line = min(grid.x, grid.y) + 1.0 - thickness;
      return 1.0 - min(line, 1.0);
    }

    void main() {
      float g1 = getGrid(cellSize, cellThickness);
      float g2 = getGrid(sectionSize, sectionThickness);

      vec3 from = worldCamProjPosition*vec3(fadeFrom);
      float dist = distance(from, worldPosition.xyz);
      float d = 1.0 - min(dist / fadeDistance, 1.0);
      vec3 color = mix(cellColor, sectionColor, min(1.0, sectionThickness * g2));

      gl_FragColor = vec4(color, (g1 + g2) * pow(d, fadeStrength));
      gl_FragColor.a = mix(0.75 * gl_FragColor.a, gl_FragColor.a, g2);
      if (gl_FragColor.a <= 0.0) discard;

      #include <tonemapping_fragment>
      #include <${_>=154?"colorspace_fragment":"encodings_fragment"}>
    }
  `),K=e.forwardRef(({args:o,cellColor:n="#000000",sectionColor:r="#2080ff",cellSize:c=.5,sectionSize:i=1,followCamera:f=!1,infiniteGrid:t=!1,fadeDistance:m=100,fadeStrength:d=1,fadeFrom:p=1,cellThickness:w=.5,sectionThickness:h=1,side:C=V,...l},v)=>{I({GridMaterial:N});const a=e.useRef(null);e.useImperativeHandle(v,()=>a.current,[]);const s=new U,P=new g(0,1,0),x=new g(0,0,0);b(k=>{s.setFromNormalAndCoplanarPoint(P,x).applyMatrix4(a.current.matrixWorld);const M=a.current.material,j=M.uniforms.worldCamProjPosition,A=M.uniforms.worldPlanePosition;s.projectPoint(k.camera.position,j.value),A.value.set(0,0,0).applyMatrix4(a.current.matrixWorld)});const u={cellSize:c,sectionSize:i,cellColor:n,sectionColor:r,cellThickness:w,sectionThickness:h},F={fadeDistance:m,fadeStrength:d,fadeFrom:p,infiniteGrid:t,followCamera:f};return e.createElement("mesh",S({ref:a,frustumCulled:!1},l),e.createElement("gridMaterial",S({transparent:!0,"extensions-derivatives":!0,side:C},u,F)),e.createElement("planeGeometry",{args:o}))});class O extends z{constructor(){super({uniforms:{time:{value:0},fade:{value:1}},vertexShader:`
      uniform float time;
      attribute float size;
      varying vec3 vColor;
      void main() {
        vColor = color;
        vec4 mvPosition = modelViewMatrix * vec4(position, 0.5);
        gl_PointSize = size * (30.0 / -mvPosition.z) * (3.0 + sin(time + 100.0));
        gl_Position = projectionMatrix * mvPosition;
      }`,fragmentShader:`
      uniform sampler2D pointTexture;
      uniform float fade;
      varying vec3 vColor;
      void main() {
        float opacity = 1.0;
        if (fade == 1.0) {
          float d = distance(gl_PointCoord, vec2(0.5, 0.5));
          opacity = 1.0 / (1.0 + exp(16.0 * (d - 0.25)));
        }
        gl_FragColor = vec4(vColor, opacity);

        #include <tonemapping_fragment>
	      #include <${_>=154?"colorspace_fragment":"encodings_fragment"}>
      }`})}}const $=o=>new g().setFromSpherical(new B(o,Math.acos(1-Math.random()*2),Math.random()*2*Math.PI)),Q=e.forwardRef(({radius:o=100,depth:n=50,count:r=5e3,saturation:c=0,factor:i=4,fade:f=!1,speed:t=1},m)=>{const d=e.useRef(null),[p,w,h]=e.useMemo(()=>{const l=[],v=[],a=Array.from({length:r},()=>(.5+.5*Math.random())*i),s=new y;let P=o+n;const x=n/r;for(let u=0;u<r;u++)P-=x*Math.random(),l.push(...$(P).toArray()),s.setHSL(u/r,c,.9),v.push(s.r,s.g,s.b);return[new Float32Array(l),new Float32Array(v),new Float32Array(a)]},[r,n,i,o,c]);b(l=>d.current&&(d.current.uniforms.time.value=l.clock.elapsedTime*t));const[C]=e.useState(()=>new O);return e.createElement("points",{ref:m},e.createElement("bufferGeometry",null,e.createElement("bufferAttribute",{attach:"attributes-position",args:[p,3]}),e.createElement("bufferAttribute",{attach:"attributes-color",args:[w,3]}),e.createElement("bufferAttribute",{attach:"attributes-size",args:[h,1]})),e.createElement("primitive",{ref:d,object:C,attach:"material",blending:R,"uniforms-fade-value":f,depthWrite:!1,transparent:!0,vertexColors:!0}))});export{K as G,Q as S};
