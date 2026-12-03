/* MapLibre custom layer: use its own globe projection; no second scene or renderer. */
window.JarvisSpaceOrbitLayer = class {
  constructor(onError) { this.id='space-orbital-3d';this.type='custom';this.renderingMode='2d';this.programs=new Map();this.points=[];this.background=[];this.satellite=null;this.orbits=false;this.satellites=false;this.dirty=true;this.onError=onError; }
  onAdd(map,gl) { this.map=map;this.buffer=gl.createBuffer(); }
  update(points,satellite,orbits,satellites,background=[]) { this.background=background;this.points=points||[];this.satellite=satellite;this.orbits=orbits;this.satellites=satellites;this.dirty=true;this.map?.triggerRepaint(); }
  shader(gl,description) {
    if(this.programs.has(description.variantName))return this.programs.get(description.variantName);
    const program=gl.createProgram();const shaders=[];
    try {
      for(const [type,source] of [[gl.VERTEX_SHADER,`#version 300 es
${description.vertexShaderPrelude}
${description.define}
in vec3 a_position;
uniform float u_size;
void main(){gl_Position=projectTileWithElevation(a_position.xy,a_position.z);gl_PointSize=u_size;}`],[gl.FRAGMENT_SHADER,`#version 300 es
precision highp float;
uniform bool u_satellite;
out vec4 color;
void main(){if(u_satellite){vec2 p=abs(gl_PointCoord-vec2(.5));bool body=p.x<.10&&p.y<.28;bool panels=p.x>.16&&p.x<.47&&p.y<.20;if(!body&&!panels)discard;}color=vec4(.75,.5,1.,.95);}`]]) {
        const shader=gl.createShader(type);shaders.push(shader);gl.shaderSource(shader,source);gl.compileShader(shader);
        if(!gl.getShaderParameter(shader,gl.COMPILE_STATUS))throw Error('Shader orbital incompatível');gl.attachShader(program,shader);
      }
      gl.linkProgram(program);if(!gl.getProgramParameter(program,gl.LINK_STATUS))throw Error('Programa orbital incompatível');
      const entry={program,attribute:gl.getAttribLocation(program,'a_position')};this.programs.set(description.variantName,entry);return entry;
    } catch(error) {gl.deleteProgram(program);throw error;} finally {for(const s of shaders)gl.deleteShader(s);}
  }
  render(gl,args) {
    if(this.failed||(!this.orbits&&!this.satellites))return;
    try {
      const {program,attribute}=this.shader(gl,args.shaderData);const d=args.defaultProjectionData;
      gl.useProgram(program);
      for(const [name,value] of [['u_projection_fallback_matrix',d.fallbackMatrix],['u_projection_matrix',d.mainMatrix]])gl.uniformMatrix4fv(gl.getUniformLocation(program,name),false,value);
      gl.uniform4fv(gl.getUniformLocation(program,'u_projection_tile_mercator_coords'),d.tileMercatorCoords);
      gl.uniform4fv(gl.getUniformLocation(program,'u_projection_clipping_plane'),d.clippingPlane);
      gl.uniform1f(gl.getUniformLocation(program,'u_projection_transition'),d.projectionTransition);
      gl.bindBuffer(gl.ARRAY_BUFFER,this.buffer);
      if(this.dirty) {
        const coordinates=[...this.points,...this.background,...(this.satellite?[this.satellite]:[])].flatMap(([lng,lat,height])=>{
          const c=window.maplibregl.MercatorCoordinate.fromLngLat([lng,lat]);return [c.x,c.y,height];
        });
        gl.bufferData(gl.ARRAY_BUFFER,new Float32Array(coordinates),gl.DYNAMIC_DRAW);this.dirty=false;
      }
      gl.enableVertexAttribArray(attribute);gl.vertexAttribPointer(attribute,3,gl.FLOAT,false,0,0);
      gl.enable(gl.BLEND);gl.blendFunc(gl.SRC_ALPHA,gl.ONE_MINUS_SRC_ALPHA);
      gl.uniform1i(gl.getUniformLocation(program,'u_satellite'),0);
      if(this.orbits&&this.points.length)gl.drawArrays(gl.LINE_STRIP,0,this.points.length);
      gl.uniform1i(gl.getUniformLocation(program,'u_satellite'),1);
      gl.uniform1f(gl.getUniformLocation(program,'u_size'),8);
      if(this.satellites&&this.background.length)gl.drawArrays(gl.POINTS,this.points.length,this.background.length);
      gl.uniform1f(gl.getUniformLocation(program,'u_size'),20);
      if(this.satellites&&this.satellite)gl.drawArrays(gl.POINTS,this.points.length+this.background.length,1);
    } catch(error) {this.failed=true;this.onError?.(error);}
  }
  onRemove(map,gl) {gl.deleteBuffer(this.buffer);for(const {program} of this.programs.values())gl.deleteProgram(program);this.programs.clear();this.map=null;}
};
