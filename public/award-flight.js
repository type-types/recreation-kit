import * as T from './three-flight.js'

const pi=Math.PI, circle=pi*2, V=(...a)=>new T.Vector3(...a)
const clamp=x=>Math.min(1,Math.max(0,x))
function smooth(a,b,x){
  const t=clamp((x-a)/(b-a))
  return t*t*(3-2*t)
}
const seconds=6.6

export function createFlight(container){
  const canvas=document.createElement('canvas')
  const context=canvas.getContext('webgl2',{antialias:true,alpha:false})
  if(!context)return null
  const info=context.getExtension('WEBGL_debug_renderer_info')
  const software=info&&/swiftshader|llvmpipe|software raster/i.test(context.getParameter(info.UNMASKED_RENDERER_WEBGL))
  const renderer=new T.WebGLRenderer({canvas,context,antialias:true})
  canvas.style.cssText='width:100%;height:100%;display:block;pointer-events:none'
  canvas.setAttribute('aria-hidden','true')
  const scene=new T.Scene(),camera=new T.PerspectiveCamera(52,1,.06,210)
  const resources=new Set()
  function own(resource){resources.add(resource);return resource}
  function release(){
    for(const resource of resources)resource.dispose()
    resources.clear()
    renderer.dispose()
    renderer.forceContextLoss()
    canvas.remove()
  }
  try{
    const world=build(scene,own,software)
    scene.add(camera)
    container.append(canvas)
    let lastIdle=-Infinity,start=0,complete,frame,closed=false,rank=3,t=0,completed=false
    function resize(){
      const w=container.clientWidth||innerWidth,h=container.clientHeight||innerHeight
      const scale=Math.min(devicePixelRatio||1,1.5,Math.sqrt((software?310000:1760000)/(w*h)))
      renderer.setSize(Math.round(w*scale),Math.round(h*scale),false)
      camera.aspect=w/h
      camera.fov=Math.max(51,Math.min(82,54/Math.sqrt(camera.aspect)))
      camera.userData.h=canvas.height/2/Math.tan(camera.fov*pi/360)
      camera.updateProjectionMatrix()
    }
    const sizing=new ResizeObserver(resize)
    function finish(){
      const done=complete
      complete=null
      done?.()
    }
    function render(now){
      if(complete)t=clamp((now-start)/(seconds*1000))
      world.update(camera,t,now*.001,rank,completed)
      renderer.render(scene,camera)
      if(t===1){completed=true;finish()}
    }
    function loop(now){
      if(closed)return
      if(complete||now-lastIdle>32){
        render(now)
        lastIdle=now
      }
      frame=requestAnimationFrame(loop)
    }
    function skip(){
      if(!complete||closed)return
      start=performance.now()-seconds*1000-10
      render(performance.now())
    }
    function destroy(){
      if(closed)return
      closed=true
      cancelAnimationFrame(frame)
      sizing.disconnect()
      canvas.removeEventListener('webglcontextlost',destroy)
      finish()
      release()
    }
    function play(value){
      if(closed)return Promise.resolve()
      finish()
      start=performance.now()
      rank=value
      t=0
      return new Promise(resolve=>{complete=resolve})
    }
    resize()
    loop(performance.now())
    sizing.observe(container)
    canvas.addEventListener('webglcontextlost',destroy)
    return {play,skip,destroy}
  }catch(error){
    release()
    throw error
  }
}

function build(scene,own,software){
  let seed=17529
  function rand(){
    seed=(seed*1664525+1013904223)>>>0
    return seed/4294967296
  }
  const pick=arr=>arr[Math.floor(rand()*arr.length)]
  const group=(parent,x=0,y=0,z=0)=>{
    const g=new T.Group()
    g.position.set(x,y,z)
    parent.add(g)
    return g
  }
  const village=group(scene)
  scene.background=new T.Color(0x192d58)
  scene.fog=new T.FogExp2(0x314575,.022)
  scene.add(new T.HemisphereLight(0xaccdff,0x6277c4,1.55))
  const moonlight=new T.DirectionalLight(0xe5f4ff,2.15)
  moonlight.position.set(4,9,-6)
  scene.add(moonlight)
  const fill=new T.DirectionalLight(0xffdbbf,1.5)
  fill.position.set(-5,3,8)
  scene.add(fill)
  const lantern=new T.PointLight(0xffad51,42,12)
  scene.add(lantern)
  const burst=new T.PointLight(0xffbd4a,0,16)
  burst.position.set(0,2.7,3)
  scene.add(burst)
  const box=own(new T.BoxGeometry()),ball=own(new T.SphereGeometry(.5,12,8))
  const bough=own(new T.ConeGeometry(.5,1,software?16:24,software?1:2))
  const vertices=bough.getAttribute('position')
  for(let i=0;i<vertices.count;i++){
    const x=vertices.getX(i),y=vertices.getY(i),z=vertices.getZ(i)
    const angle=Math.atan2(x,z)
    const drape=Math.max(0,-y)*(.64+.25*Math.cos(8*angle)+.12*Math.cos(16*angle))
    vertices.setXYZ(i,x*(1+.18*drape),y-.12*drape,z*(1+.18*drape))
  }
  bough.computeVertexNormals()
  const cone=own(new T.ConeGeometry(.5,1,12))
  const jewel=own(new T.SphereGeometry(.5,software?4:7,software?3:5))
  const post=own(new T.CylinderGeometry(.5,.5,1,10))
  const plane=own(new T.PlaneGeometry())
  const matte=own(new T.MeshLambertMaterial()),lit=own(new T.MeshBasicMaterial())
  const snow=0xd9ebff,night=0x12243f,pine=0x06463d,warm=0xffde8a
  const batches=new Map(),dummy=new T.Object3D(),halos=[]
  function add(shape,color,x,y,z,w,h,d,rx=0,ry=0,rz=0,mat=matte){
    if(shape===ball&&w<.8)shape=jewel
    const key=shape.id+'-'+mat.id
    if(!batches.has(key))batches.set(key,{shape,mat,items:[]})
    dummy.position.set(x,y,z)
    dummy.rotation.set(rx,ry,rz)
    dummy.scale.set(w,h,d)
    dummy.updateMatrix()
    batches.get(key).items.push([dummy.matrix.clone(),new T.Color(color)])
  }
  function mesh(parent,geo,material,x,y,z,w=1,h=1,d=1){
    const node=new T.Mesh(geo,material)
    node.position.set(x,y,z)
    node.scale.set(w,h,d)
    parent.add(node)
    return node
  }
  function hazeTexture(){
    const c=document.createElement('canvas')
    c.width=c.height=128
    const ctx=c.getContext('2d')
    const ramp=ctx.createRadialGradient(64,64,0,64,64,64)
    for(const [pos,a] of [[0,1],[.18,.75],[.5,.3],[1,0]])ramp.addColorStop(pos,'rgba(255,255,255,'+a+')')
    ctx.fillStyle=ramp
    ctx.fillRect(0,0,128,128)
    return own(new T.CanvasTexture(c))
  }
  const haze=hazeTexture()
  const pool=own(new T.MeshBasicMaterial({map:haze,transparent:true,depthWrite:false,blending:T.AdditiveBlending,opacity:.73}))
  const shadow=own(new T.MeshBasicMaterial({map:haze,transparent:true,depthWrite:false,opacity:.78}))
  const disc=(mat,c,x,z,w,d)=>add(plane,c,x,.035,z,w,d,1,-pi/2,0,0,mat)
  const shade=(x,z,w,d)=>disc(shadow,0x152955,x,z,w,d)
  function glow(x,y,z,size,color=0xff9635){
    halos.push([x,y,z,size,color])
  }
  function bulb(x,y,z,size,c=warm){
    add(ball,c,x,y,z,size,size,size,0,0,0,lit)
    glow(x,y,z+.045,size*7,c===warm?0xff9635:c)
  }
  function star(x,y,z,r){
    for(let i=0;i<5;i++){
      const a=circle*i/5
      add(cone,warm,x+Math.sin(a)*r*.43,y+Math.cos(a)*r*.43,z,r*.7,r*1.1,r*.36,0,0,-a,lit)
    }
    glow(x,y,z+.1,5*r)
  }
  // Pitched roofs and half timbered facades face the lane.
  const walls=[0x932b32,0x16716a,0xad5831,0x3e5985,0xac7046,0x862939]
  function cottage(side,distance,z,detail){
    const w=5+rand()*1.4,h=3.4+rand()*2.5,d=5.3
    function part(shape,c,u,v,a,l,b,e,angle=0,material=matte){
      add(shape,c,side*(distance-a),v,z+side*u,l,b,e,0,-side*pi/2,angle,material)
    }
    const front=d/2,wall=pick(walls)
    shade(side*distance,z,12,10)
    part(box,wall,0,h/2,0,w,h,d)
    const tip=h+w*.36
    for(let i=0;i<8;i++)part(box,wall,0,h+.045*w*i,0,w*(1-i/8),w*.05,d)
    for(const sign of [-1,1]){
      const tilt=-sign*.63
      part(box,night,sign*w*.255,h+w*.174,0,w*.75,.23,d+.86,tilt)
      part(box,snow,sign*w*.255,h+w*.174+.2,0,w*.75,.34,d+.91,tilt)
      if(detail){
        part(box,0x693c30,sign*(w*.5-.12),h*.5,front+.02,.16,h,.12)
        part(box,0x633737,sign*w*.255,h+w*.174,front+.4,w*.74,.21,.11,tilt)
        part(box,0xffd096,sign*w*.255,h+w*.174+.18,front+.4,w*.74,.08,.1,tilt,lit)
        for(let k=0;k<8;k++){
          const u=sign*(w*.493-k*w*.054)
          const len=.17+.43*Math.abs(Math.sin(3*k+z))
          part(cone,snow,u,tip+.26-Math.abs(u)*.73-len*.44,front+.46,.072,len,.07,pi)
        }
      }
    }
    part(box,0x6b3941,w*.28,tip-.25,-1,.65,2.45,.7)
    part(box,snow,w*.28,tip+.97,-1,.84,.21,.86)
    if(detail){
      part(box,0x492233,0,h,front+.04,w,.18,.12)
      part(box,0x4e2d2a,0,.085,front+.32,1.64,.19,.73)
      part(box,snow,0,.179,front+.38,1.64,.07,.76)
      part(box,0x412535,0,1.12,front+.07,1.18,2.28,.15)
      part(box,0xffc759,0,1.67,front+.18,.71,.68,.09,0,lit)
      part(box,snow,0,2.37,front+.25,1.55,.19,.62)
      part(ball,0xffba33,.37,1,front+.21,.16,.16,.16)
      part(ball,night,0,h+.68,front+.09,.94,.94,.1)
      part(ball,warm,0,h+.68,front+.15,.74,.74,.08,0,lit)
      for(let i=-6;i<=6;i++){
        const u=w*i*.094
        bulb(side*(distance-front-.49),tip+.03-Math.abs(u)*.735,z+side*u,.117,i%3?warm:0xff5049)
      }
    }
    for(const sign of [-1,1]){
      for(const y of h>4.62?[1.42,h-1]:[1.59]){
        const u=sign*w*.3
        const c=pick([0xffb638,0xffe493,0xffcb5a,0xfff2b6])
        part(box,night,u,y,front+.045,1.29,1.57,.14)
        part(box,c,u,y,front+.13,1.06,1.32,.08,0,lit)
        part(box,night,u,y,front+.2,.083,1.34,.05)
        part(box,night,u,y+.15,front+.2,1.09,.08,.05)
        part(box,snow,u,y-.76,front+.23,1.49,.2,.47)
        if(detail){
          glow(side*(distance-front-.31),y,z+side*u,3.1)
          for(let k=-3;k<=3;k++)part(ball,k%2?pine:0xc22426,u+k*.17,y-.68,front+.41,.225,k%2?.205:.154,.21)
          if(y<2)disc(pool,0xffa03f,side*(distance-front-.46),z+side*u,4,2.35)
        }
        part(box,c,sign*w*.37,y,-1,.06,1.17,1.12,0,lit)
        add(box,c,side*(distance+sign*1.25),y,z+w/2+.04,1.05,1.33,.09,0,0,0,lit)
        add(box,night,side*(distance+sign*1.25),y,z+w/2+.12,.084,1.36,.04)
      }
    }
  }
  function fir(x,z,h,dressed=false){
    const r=h*.25
    shade(x,z,3*r,2.5*r)
    add(post,0x52382e,x,h*.14,z,h*.1,h*.28,h*.1)
    for(let i=0;i<5;i++){
      const size=2*r*(1-i*.158),bottom=h*(.1+i*.153),len=h*(.45-i*.034)
      add(cone,i%2?0x075354:pine,x,bottom+len/2,z,size,len,size)
      add(Math.abs(x)>10||z< -13?cone:bough,snow,x,bottom+len*.64,z,size*.79,len*.81,size*.79)
      if(dressed){
        const count=32-i*4
        for(let k=0;k<count;k++){
          const a=k*circle/count
          const px=x+Math.cos(a)*size*.505,pz=z+Math.sin(a)*size*.505
          bulb(px,bottom+.04,pz,.09+h*.006,k%4?warm:0xff3746)
          if(k%3===0)add(ball,k%2?0xf63830:0xffac26,px,bottom-.12,pz,.24,.24,.24)
        }
      }
    }
    if(dressed)star(x,h+.22,z,.57)
  }
  function lamp(x,z){
    const c=0x162039
    add(post,c,x,1.74,z,.105,3.48,.105)
    add(post,c,x,.46,z,.26,.96,.26)
    add(post,c,x,.09,z,.55,.2,.55)
    add(box,c,x,3.13,z,.53,.12,.53)
    add(box,0xffeb9e,x,3.49,z,.39,.64,.39,0,0,0,lit)
    for(const a of [-.21,.21])for(const b of [-.21,.21])add(box,c,x+a,3.48,z+b,.038,.7,.038)
    add(cone,c,x,3.98,z,.97,.44,.97)
    add(cone,snow,x,4.08,z,.87,.35,.87)
    glow(x,3.48,z+.29,4.6)
    disc(pool,0xff9b3f,x,z,6.8,7.6)
  }
  add(box,0x9ebde7,0,-.26,20,190,.5,225)
  add(box,0x809fcc,0,-.042,24,7.7,.092,88)
  for(let i=0;i<130;i++){
    const a=i*circle/130,h=6+rand()*16
    add(cone,0x50719a,Math.sin(a)*61,2,14+Math.cos(a)*76,21,h*2,20)
    add(cone,0xabccdf,Math.sin(a)*61,h*.75+2,14+Math.cos(a)*76,6,h*.56,6)
  }
  for(const side of [-1,1]){
    for(let i=-3;i<11;i++){
      const z=7.6*i+2
      if(i!==0&&i!==-1)cottage(side,8.35+rand()*.88,z,true)
      cottage(side,17+rand(),z+2.7,false)
      if(i%2)lamp(side*4.23,z-.18)
      fir(side*(5.65+rand()),z+3.8,3.7+rand()*3,i%3===1)
      fir(side*(12+rand()*2),z,6+rand()*6)
    }
    for(let i=0;i<98;i++){
      const z=-8+i*.84
      add(ball,snow,side*(4.77+rand()*.75),-.12,z,2+rand(),.9+rand()*.72,1.75+rand())
      add(box,0xc3d4f3,side*3.67,.042,z,.54,.086,.78)
    }
    for(let i=0;i<(software?21:42);i++)fir(side*(20+rand()*25),rand()*94-27,4+rand()*10)
    for(let i=0;i<14;i++)fir(side*rand()*19,-15-rand()*20,5+rand()*9)
  }
  for(const z of [15,26,36,52]){
    for(let k=-18;k<=18;k++){
      const u=k/18,x=6.4*u,y=5.55+1.32*u*u
      add(box,night,x,y,z,.39,.031,.038,0,0,.39*u)
      bulb(x,y-.098,z,.14,k%5?warm:0xff4b49)
    }
    for(const q of [-1,1])add(post,night,5.1*q,3.2,z,.095,6.4,.095)
    add(box,night,0,5.33,z,.028,.39,.028)
    star(0,4.99,z,.31)
  }
  fir(-5.8,-4,10.4,true)
  fir(5.6,-3.5,7.55,true)
  shade(0,0,9,9)
  shade(0,1.74,7,3.8)
  for(const side of [-1,1]){
    shade(3.46*side,0,4.8,13)
    for(let i=0;i<6;i++)shade(3.5*side,-2.8+i*1.2,2.4,2.35)
    for(let i=0;i<24;i++){
      const z=5+i*1.52
      const x=side*2.6+Math.sin(z*.53)*.24
      for(const step of [-1,1])add(ball,0x6881a8,x+.125*step,-.023,z+.36*step,.158,.062,.31,0,.075*step)
    }
    for(let i=0;i<7;i++)disc(pool,0xffb953,side*3.42,3+i*7,2.4,5)
  }
  // A steep bell tower anchors the skyline.
  add(box,0x833e40,5,5.2,-14,4.4,10.5,4.4)
  for(const y of [8,10.5])add(box,snow,5,y,-14,4.85,.32,4.85)
  add(cone,night,5,13.8,-14,6.6,7,6.6)
  add(cone,snow,5,14.45,-14,5.65,6.12,5.65)
  add(ball,night,5,9.22,-11.78,2.37,2.37,.2)
  add(ball,warm,5,9.22,-11.65,1.94,1.94,.14,0,0,0,lit)
  for(let k=0;k<12;k++){
    const a=k*pi/6
    add(box,night,5+.83*Math.sin(a),9.22+.83*Math.cos(a),-11.53,.049,.134,.05,0,0,-a)
  }
  add(box,night,5.15,9.5,-11.5,.07,.77,.07,0,0,-.47)
  add(box,night,4.78,9.35,-11.5,.07,.57,.07,0,0,1.09)
  star(5,17.7,-14,.52)
  for(const {shape,mat,items} of batches.values()){
    const batch=own(new T.InstancedMesh(shape,mat,items.length))
    items.forEach(([matrix,color],i)=>{batch.setMatrixAt(i,matrix);batch.setColorAt(i,color)})
    village.add(batch)
  }
  batches.clear()
  const time={value:0},light={value:0},fade={value:0},aspect={value:1},scale={value:1}
  function shader(vertexShader,fragmentShader,parameters={}){
    return own(new T.ShaderMaterial({
      uniforms:{time,light,fade,aspect,scale},vertexShader,fragmentShader,...parameters
    }))
  }
  const screen=`
    varying vec2 vUv;
    void main(){
      vUv=uv;
      gl_Position=vec4(position.xy*2.,1.,1.);
    }`
  const sky=mesh(village,plane,shader(screen,`
    varying vec2 vUv;
    uniform float aspect;
    void main(){
      vec2 p=(vUv-vec2(.30,.82))*vec2(aspect,1.);
      float d=length(p);
      vec3 c=mix(vec3(.42,.50,.71),vec3(.026,.056,.20),smoothstep(.35,1.06,vUv.y));
      c+=.35*exp(-8.*d)*vec3(.7,.87,1.)+.2*exp(-28.*d);
      c=mix(c,vec3(1.,.97,.82),1.-smoothstep(.044,.046,d));
      gl_FragColor=vec4(c,1.);
    }`,{depthWrite:false}),0,0,0)
  sky.frustumCulled=false
  sky.renderOrder=-1000

  function points(parent,list,vertex,fragment){
    const geo=own(new T.BufferGeometry())
    geo.setAttribute('position',new T.Float32BufferAttribute(list.flatMap(a=>a.slice(0,3)),3))
    geo.setAttribute('size',new T.Float32BufferAttribute(list.map(a=>a[3]),1))
    geo.setAttribute('tint',new T.Float32BufferAttribute(list.flatMap(a=>new T.Color(a[4]).convertLinearToSRGB().toArray()),3))
    const mat=shader(vertex,fragment,{transparent:true,depthWrite:false,blending:T.AdditiveBlending})
    const node=new T.Points(geo,mat)
    node.frustumCulled=false
    parent.add(node)
    return node
  }
  const rows=(count,create)=>Array.from({length:count},(_,i)=>create(i))
  points(village,halos,`
    attribute float size; attribute vec3 tint;
    uniform float time,scale;
    varying vec3 c;
    void main(){
      vec4 view=modelViewMatrix*vec4(position,1.);
      gl_Position=projectionMatrix*view;
      gl_PointSize=max(1.,scale*size/max(1.,-view.z));
      c=tint*(.58+.07*cos(time*3.+position.x*4.))*smoothstep(-67.,-6.,view.z);
    }`,`
    varying vec3 c;
    void main(){
      float r=length(gl_PointCoord-.5)*2.;
      gl_FragColor=vec4(c,exp(-r*6.)+.18*(1.-smoothstep(.05,.98,r)));
    }`)
  points(village,rows(12500,()=>[rand()*33-16.5,rand()*22,rand()*78-12,.028+rand()*.076,0xf3fcff]),`
    attribute float size; uniform float time,scale; varying float opacity;
    void main(){
      vec3 p=position;
      p.y=mod(p.y-time*(.54+size*10.),22.);
      p.x+=1.15*sin(time*.61+p.z+p.y*.23);
      p.z+=.64*sin(time*.4+p.x*.7);
      vec4 mv=modelViewMatrix*vec4(p,1.);
      gl_Position=projectionMatrix*mv;
      float s=scale*size/max(.5,-mv.z);
      gl_PointSize=clamp(s,1.35,24.);
      opacity=clamp(s,.12,.85)*smoothstep(.28,2.,-mv.z)*smoothstep(-42.,-9.,mv.z);
    }`,`
    varying float opacity;
    void main(){
      gl_FragColor=vec4(.8,.88,1.,opacity*(1.-smoothstep(.13,.51,length(gl_PointCoord-.5))));
    }`)

  const gift=group(village)
  function satin(c,metalness,roughness){
    return own(new T.MeshStandardMaterial({color:c,metalness,roughness,side:T.DoubleSide}))
  }
  const paper=satin(0xc0072f,.21,.35),gold=satin(0xffad18,.45,.24)
  const edge=satin(0xffdd6f,.32,.23),red=satin(0x61051b,.18,.52)
  const shine=shader(`
    varying vec2 vUv;
    void main(){
      vUv=uv;
      gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
    }`,`
    varying vec2 vUv;
    uniform float time;
    void main(){
      vec2 p=vUv-.5;
      float a=atan(p.y,p.x);
      float d=length(p);
      float rays=.09*(cos(a*13.+time*.9)+cos(a*27.-time*.8));
      float c=clamp(1.34-d*2.0+rays,0.,1.);
      gl_FragColor=vec4(1.,.67+c*.33,.17+c*.82,1.);
    }`)
  const core=mesh(gift,box,shine,0,1.91,-.01,4.03,3.61,3.72)
  const lid=group(gift,0,3.75,-2.04)
  mesh(lid,box,paper,0,.21,2.04,4.57,.59,4.38)
  mesh(lid,box,red,0,-.074,2.04,4.55,.085,4.35)
  mesh(lid,box,gold,0,.21,2.04,.76,.64,4.45)
  mesh(lid,box,gold,0,.22,2.04,4.61,.63,.67)
  const door=[]
  for(const side of [-1,1]){
    mesh(gift,box,paper,side*2.089,1.93,0,.14,3.8,4)
    mesh(gift,box,gold,side*2.095,1.9,0,.18,3.78,.66)
    mesh(gift,box,gold,side*2.095,1.9,0,.17,.52,4.01)
    const leaf=group(gift,side*2.16,0,2)
    door.push(leaf)
    const x=-side*1.08
    mesh(leaf,box,paper,x,1.91,0,2.158,3.74,.14)
    mesh(leaf,box,gold,x,1.93,0,2.154,.54,.176)
    mesh(leaf,box,gold,-side*1.97,1.91,0,.366,3.72,.196)
    for(const j of [-1,1]){
      mesh(leaf,box,edge,x,1.93+.22*j,.095,2.15,.018,.018)
      mesh(leaf,box,edge,-side*(1.97+.13*j),1.9,.1,.019,3.7,.02)
      mesh(leaf,box,edge,x,1.92+1.72*j,.076,1.88,.02,.012)
      mesh(leaf,box,edge,x+.945*j,1.92,.076,.02,3.46,.012)
    }
    for(let i=0;i<16;i++){
      const px=side*(-.34-(i%4)*.36),py=.41+Math.floor(i/4)*.92
      mesh(leaf,box,edge,px,py,.073,.065,.065,.007).rotation.z=pi/4
    }
    mesh(lid,box,edge,0,.2+side*.205,4.236,4.52,.027,.016)
    mesh(lid,box,edge,side*.31,.2,4.275,.022,.62,.012)
  }
  // Two halves of the gilt seal travel with their own door.
  for(const [i,leaf] of door.entries()){
    const canvas=document.createElement('canvas')
    canvas.width=canvas.height=256
    const ctx=canvas.getContext('2d')
    ctx.translate(128,128)
    const seal=ctx.createRadialGradient(-48,-40,6,0,0,130)
    seal.addColorStop(0,'#e93536')
    seal.addColorStop(1,'#700820')
    ctx.fillStyle=seal
    ctx.strokeStyle='#ffe092'
    ctx.lineWidth=7
    ctx.beginPath()
    ctx.arc(0,0,120,0,circle)
    ctx.fill()
    ctx.stroke()
    ctx.lineWidth=2
    ctx.beginPath()
    ctx.arc(0,0,110,0,circle)
    ctx.stroke()
    ctx.strokeStyle='#fff3c5'
    ctx.lineCap='round'
    ctx.lineWidth=6
    for(let n=0;n<6;n++){
      ctx.rotate(pi/3)
      ctx.beginPath()
      ctx.moveTo(0,0)
      ctx.lineTo(0,89)
      for(const t of [34,59]){
        ctx.moveTo(-19,t+17)
        ctx.lineTo(0,t)
        ctx.lineTo(19,t+17)
      }
      ctx.stroke()
    }
    const stamp=own(new T.CanvasTexture(canvas))
    stamp.colorSpace=T.SRGBColorSpace
    stamp.offset.x=i*.5
    stamp.repeat.x=.5
    mesh(leaf,plane,own(new T.MeshBasicMaterial({map:stamp,alphaTest:.45})),(1-i*2)*1.92,1.93,.113,.48,.96,1)
  }
  // Curved ribbon strips use an independent twist at every station.
  function bow(nodes,width,twist){
    const path=new T.CatmullRomCurve3(nodes.map(p=>V(...p)))
    const pos=[],indices=[],seams=[[],[]]
    for(let i=0;i<=60;i++){
      const t=i/60,p=path.getPoint(t),dir=path.getTangent(t)
      const vertical=V(0,0,1).cross(dir).normalize()
      const normal=V().crossVectors(dir,vertical)
      const angle=twist(t)
      const across=vertical.multiplyScalar(Math.cos(angle)).addScaledVector(normal,Math.sin(angle))
      const w=width*(.79+.21*Math.sin(t*pi))
      for(let j=0;j<=4;j++){
        const bend=V().crossVectors(dir,across).multiplyScalar(.046*Math.sin(pi*j/4))
        const pt=p.clone().addScaledVector(across,w*(j/4-.5)).add(bend)
        pos.push(...pt.toArray())
        if(j===0||j===4)seams[j/4].push(pt)
        const a=i*5+j
        if(i&&j)indices.push(a-6,a-1,a,a-6,a,a-5)
      }
    }
    const geo=own(new T.BufferGeometry())
    geo.setAttribute('position',new T.Float32BufferAttribute(pos,3))
    geo.setIndex(indices)
    geo.computeVertexNormals()
    mesh(lid,geo,gold,0,.55,2.05)
    for(const seam of seams){
      mesh(lid,own(new T.TubeGeometry(new T.CatmullRomCurve3(seam),56,.014,5)),edge,0,.55,2.05)
    }
  }
  for(const s of [-1,1]){
    bow([[0,.21,0],[s*.65,.95,-.16],[s*1.38,1.11,-.27],[s*1.7,.66,.05],[s*1.39,.21,.32],[s*.7,.08,.32],[0,.18,.19]],.64,t=>1.07+.66*Math.sin(t*circle+s))
    bow([[0,.22,0],[s*.52,.21,.63],[s*1.18,.09,1.14],[s*1.69,.1,1.91],[s*1.84,-.13,2.24],[s*1.94,-.62,2.43]],.49,t=>.7+.87*t)
  }
  mesh(lid,ball,gold,0,.89,2.32,.84,.68,.83)
  for(let i=0;i<12;i++){
    const x=(i%2?-1:1)*(2.78+rand()*.62)
    const size=.45+rand()*.53
    const toy=group(village,x,.07,-2.67+Math.floor(i/2)*1.15)
    toy.rotation.y=rand()*1.36
    const wrap=satin(pick([0x0b8383,0xc0123b,0xdd783b,0x115d3b]),.11,.39)
    mesh(toy,box,wrap,0,size*.5,0,size,size,size)
    mesh(toy,box,edge,0,size*.51,0,size*.16,size*1.02,size*1.02)
    mesh(toy,box,gold,0,size*.51,0,size*1.02,size*1.018,size*.16)
    mesh(toy,ball,gold,0,size*1.03,0,size*.45,size*.19,size*.37)
  }

  // A screen-space light bloom hides the camera cut inside the box.
  const flash=mesh(scene,plane,shader(screen,`
    uniform float light,fade,time,aspect;
    varying vec2 vUv;
    void main(){
      vec2 p=(vUv-.5)*vec2(aspect,1.);
      float r=length(p);
      float a=atan(p.y,p.x);
      float sun=max(0.,1.-r*.96);
      float rays=.032*(sin(a*19.+time*.4)+sin(a*32.-time*.3)+sin(a*47.+time*.27));
      vec3 color=mix(vec3(.64,.245,.055),vec3(1.,.889,.56),sun)+sun*rays;
      color=mix(vec3(1.,.986,.86),color,fade);
      float mask=smoothstep(0.,.55,light)*max(0.,1.-r*(1.-light)*2.4);
      float grain=fract(sin(dot(floor(gl_FragCoord.xy),vec2(12.9898,78.233)))*43758.5453);
      float vignette=.041*grain+.42*smoothstep(.20,1.22,r);
      gl_FragColor=vec4(mix(vec3(.018,.014,.088),color,smoothstep(0.,.38,mask)),max(mask,vignette*(1.-light)));
    }`,{transparent:true,depthTest:false,depthWrite:false}),0,0,0)
  flash.frustumCulled=false
  flash.renderOrder=30
  const sparkles=points(scene,rows(410,()=>[rand(),rand(),rand(),rand(),warm]),`
    attribute float size;
    uniform float light,time,scale;
    varying float strength;
    void main(){
      float speed=.033+position.z*.071;
      vec2 p=vec2(position.x+.028*sin(1.2*time+position.z*20.),fract(position.y+time*speed));
      gl_Position=vec4(2.*p-1.,0.,1.);
      gl_PointSize=(3.+size*size*29.)*max(.6,scale/900.);
      strength=light*(.6+.38*sin(time*2.+position.y*51.));
    }`,`
    varying float strength;
    void main(){
      vec2 p=abs(gl_PointCoord*2.-1.);
      float d=length(p);
      float crossGlow=exp(-23.*min(p.x,p.y)-d*2.7);
      gl_FragColor=vec4(1.,.88,.51,strength*(crossGlow+.5*exp(-d*4.)+.2*(1.-smoothstep(.4,.52,d))));
    }`)
  sparkles.material.depthTest=false
  sparkles.renderOrder=32
  const route=new T.CatmullRomCurve3([
    V(-5,14.8,58),V(-2,9.7,48),V(1.25,3.68,39),V(-.65,2.78,28),
    V(-1.1,2.12,19),V(1.18,2.64,12),V(.88,3.23,8.55),V(.22,2.71,7.32),
    V(0,2.03,5.65),V(0,1.94,.24)
  ])
  return {update(camera,t,clock,rank,again){
    time.value=clock
    aspect.value=camera.aspect
    scale.value=camera.userData.h
    const idle=1-smooth(0,.18,t)
    const path=route.getPoint(t)
    const direction=rank===2?-1:1
    path.x*=direction
    path.x+=idle*.48*Math.sin(clock*.32)
    path.y+=idle*.14*Math.cos(clock*.59)
    const stop=1-smooth(.66,.94,t)
    path.z+=Math.min(5,Math.max(0,5/camera.aspect-4.5))*smooth(.44,.69,t)*stop
    camera.position.copy(path)
    camera.lookAt(.22*path.x,2.02+idle*.49+smooth(.35,.62,t)*.6*stop,Math.max(-.4,path.z*.76-10-idle*36))
    camera.rotateZ(.043*Math.sin(t*4*pi)*direction*smooth(0,.17,t)*stop)
    lantern.position.set(path.x-3,path.y+2.42,path.z-3)
    const open=smooth(.686,.82,t),gates=smooth(.739,.879,t)
    lid.rotation.x=-1.76*open
    lid.position.y=3.75+.31*Math.sin(pi*open)+open*.55
    door[0].rotation.y=-1.85*gates
    door[1].rotation.y=1.85*gates
    paper.color.setHex(rank===2?0x008579:rank===1?0xcc0030:0xc60f38)
    burst.intensity=.75+open*21+gates*80
    core.visible=t>.62
    const emerge=again?1-smooth(0,.101,t):0
    light.value=Math.max(emerge,smooth(.742,.936,t))
    fade.value=Math.max(emerge,smooth(.936,1,t))
    village.visible=t<.936
  }}
}
