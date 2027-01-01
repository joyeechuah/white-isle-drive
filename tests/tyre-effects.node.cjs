// node --test tests/tyre-effects.node.cjs
// Exercise the game's actual wheel contacts, effect buffers and camera hooks without a WebGL context.
const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs"), path = require("node:path"), vm = require("node:vm");
const THREE = require("../vendor/three.min.js");
const html = fs.readFileSync(path.join(__dirname, "..", "index.html"), "utf8").replace(/\r\n/g, "\n");
const line = prefix => {
  const s = html.split("\n").find(v => v.startsWith(prefix));
  assert.ok(s, prefix);
  return s;
};
function section(start, end) {
  const i = html.indexOf(start), j = html.indexOf(end, i + 1);
  assert.ok(i >= 0 && j > i, start);
  return html.slice(i, j);
}
const script = new vm.Script([
  ...["const TAU=", "const clamp=", "const lerp=", "const smooth=", "const rnd=", "function speedF(", "function replayReset("].map(line),
  section("const TYRE_FX=", "function updateLampLights("),
  section("function syncRenderView(", "function frame(ts)"),
  "({placeCarMesh,syncRenderView,replayReset})"
].join("\n"));

function game(touch = false) {
  const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera();
  camera.position.set(0, 3, -7);
  const P = {x:0, z:0, h:0, pitch:0, roll:0, vx:12, vz:23, steer:0, slide:0, onRoad:true, hitT:0};
  const pc = {G:new THREE.Group(), wb:1.5, tr:.9, wr:.32, under:{c:[]}, wheels:[], front:[],
    steerWheel:new THREE.Group(), tailM:{color:new THREE.Color()}};
  const env = {THREE, camera, scene, pc, P, V3:THREE.Vector3, state:"DRIVE", isTouch:touch,
    save:{gfx:0}, night:0, reducedMotionOn:false, WTH:{wet:0}, WALK_W:2.8, RPL:{},
    inTown:(x,z)=>x>548&&x<772&&z>-132&&z<202, surfH:(x,z) => .04*x+.08*z, kB:()=>false, kG:()=>false, rideH:()=>0,
    headLight:{}, fillLight:{}, lampFactor:0, sky:new THREE.Group(), stars:new THREE.Group(),
    sun:new THREE.DirectionalLight(), MOON:new THREE.Vector3(), gW:()=>new THREE.Vector3()};
  const hooks = script.runInNewContext(env);
  const marks = scene.getObjectByName("Tyre marks"), mist = scene.getObjectByName("Tyre mist");
  function run(frames=30, dt=1/60) {
    for(let i=0;i<frames;i++){
      P.x+=dt*P.vx;P.z+=dt*P.vz;
      hooks.placeCarMesh(dt);hooks.syncRenderView();
    }
  }
  return {P,env,marks,mist,run,...hooks};
}
const count = m => m.geometry.drawRange.count / 6;
const close = (a,b) => assert.ok(Math.abs(a-b)<.0001, a+" vs "+b);
const empty = g => {
  for (const m of [g.marks,g.mist]) {assert.equal(m.visible,false);assert.equal(count(m),0)}
};

test("no tyre effects for a straight handbrake, mild turn, crawling, crash, flight or sea",()=>{
  for(const flags of [{vx:0,slide:1},{vx:4,slide:1},{vx:6,vz:6},{hitT:.4},{knocked:true},{air:true},{water:true}]){
    const g=game();Object.assign(g.P,flags);g.run();empty(g);
  }
});
test("a real dry slide draws two continuous strips at the rear contacts on a slope",()=>{
  const g=game(), {P,env,marks,mist}=g;
  P.h=Math.PI/2;P.vx=23;P.vz=12;
  g.run(9);
  assert.ok(count(marks)>=4 && count(mist)>0);
  const v=marks.geometry.attributes.position;
  for(let j=0;j<2;j++){
    const k=4*j;
    close(v.getX(k),23/60-env.pc.wb);
    const z=12/60+(j?-1:1)*env.pc.tr;
    close((v.getZ(k)+v.getZ(k+1))/2,z);
    close(v.getY(k),env.surfH(v.getX(k),z)+.014);
    for (const get of ["getX","getY","getZ"]) close(v[get](k+2),v[get](k+8));
  }
  assert.deepEqual([P.vx,P.vz,P.h,P.steer,P.slide],[23,12,Math.PI/2,0,0]);
});
test("spray, dust and smoke have different colours. Town footways stay clean",()=>{
  for(const surface of ["wet","soil","road","footway","town"]){
    const g=game();
    if(surface==="wet"){g.env.WTH.wet=1;g.P.vx=0}
    if(surface==="soil"||surface==="footway")g.P.onRoad=false;
    if(surface==="town"){g.P.onRoad=false;g.P.x=600}
    if(surface==="footway")g.P.nr={e:{half:3,type:"town"},d:4};
    g.run();
    if(surface==="footway"||surface==="town"){empty(g);continue}
    const c=g.mist.geometry.attributes.color;
    assert.ok(count(g.mist)>0 && c.getW(0)>0);
    assert.equal(count(g.marks)>0,surface==="road");
    if(surface==="soil")assert.ok(c.getX(0)>c.getZ(0));
    if(surface==="wet")assert.ok(c.getZ(0)-c.getX(0)>.2);
    if(surface==="road")assert.ok(Math.abs(c.getZ(0)-c.getX(0))<.1);
  }
});
test("water spray arcs down under gravity and expires",()=>{
  const g=game();g.env.WTH.wet=1;g.run(4);
  const pos=g.mist.geometry.attributes.position,y=()=>(pos.getY(0)+pos.getY(3))/2;
  const start=y();g.P.vx=g.P.vz=0;g.run(10);const peak=y();g.run(7);
  assert.ok(peak>start && y()<peak);g.run(5);empty(g);
});
test("all puff corners clear the ground as particles grow, drift and turn towards the camera",()=>{
  for(const mode of ["smoke","dust","spray"])for(const slope of [0,1,-1,2]){
    const g=game(), {P,env,mist}=g;
    const height=(x,z)=>slope===2?2+.28*Math.abs(x-4)-.17*z:2+slope*(.08*x-.12*z);
    env.surfH=env.meshH=height;
    if(mode==="dust"&&slope===2)P.nr=null;
    if(mode==="dust")P.onRoad=false;
    if(mode==="spray")env.WTH.wet=1;
    P.h=.3;P.vx=19;P.vz=16;
    let samples=0;
    for(let frame=0;frame<80;frame++){
      if(frame===25)P.vx=P.vz=0;
      env.camera.rotation.set(-.42,frame*.07,.17);
      g.run(1);
      const v=mist.geometry.attributes.position;
      for(let i=0;i<count(mist)*4;i++){
        const gap=v.getY(i)-height(v.getX(i),v.getZ(i));
        assert.ok(gap>=-1e-5,mode+" frame "+frame+" corner "+i+" clearance "+gap);
        samples++;
      }
    }
    assert.ok(samples>100,mode+" must exercise live puffs");
    assert.equal(count(mist),0);
  }
});
test("grass dust stays lighter and more opaque than the old brown tint",()=>{
  const g=game(true);g.P.onRoad=false;g.run(3);
  const c=g.mist.geometry.attributes.color;
  assert.ok(count(g.mist)>0);
  assert.ok(c.getX(0)>.7 && c.getY(0)>.5 && c.getW(0)>.4);
});
test("reduced motion keeps tracks, suppresses puffs, and tracks expire",()=>{
  const g=game(true);g.env.reducedMotionOn=true;g.run();
  assert.ok(count(g.marks)>0);assert.equal(count(g.mist),0);
  g.P.vx=g.P.vz=0;g.run(310);empty(g);
});
test("photo camera turns around frozen puffs, no live effects in a replay or garage",()=>{
  const g=game();g.run();const pos=g.mist.geometry.attributes.position;
  const x=pos.getX(0)+pos.getX(3),old=pos.getX(0);
  g.env.state="PHOTO";g.env.camera.rotation.y=Math.PI/2;g.syncRenderView();
  assert.notEqual(pos.getX(0),old);close(x,pos.getX(0)+pos.getX(3));
  for (const s of ["REPLAY","GARAGE","MAP"]){g.env.state=s;g.syncRenderView();empty(g)}
  g.env.state="DRIVE";g.syncRenderView();assert.ok(count(g.marks)>0);
  g.replayReset();g.syncRenderView();empty(g);
});
test("no strip bridges a teleport or a slide interrupted by normal driving",()=>{
  const g=game();g.run();g.P.x+=150;g.run(1);empty(g);
  g.run();const n=count(g.marks);g.P.vx=0;g.run();g.P.vx=12;g.run(1);
  assert.equal(count(g.marks),n);
});
test("fixed buffers and valid draw ranges across 20, 30, 60 and 120 Hz, on touch and desktop",()=>{
  for(const touch of [true,false])for(const rate of [20,30,60,120]){
    const g=game(touch),objects=g.env.scene.children.slice(),buf=objects.map(m=>m.geometry.attributes.position.array);
    g.run(rate*10,1/rate);
    assert.equal(objects.length,2);assert.equal(g.env.scene.children.length,2);
    for (const [i,m] of objects.entries()){
      const a=m.geometry.attributes;
      assert.equal(a.position.array,buf[i]);assert.ok(buf[i].every(Number.isFinite));
      assert.ok(m.visible && count(m)>0 && m.geometry.drawRange.count<=m.geometry.index.count);
      assert.equal(a.color.itemSize,4);assert.equal(m.material.depthWrite,false);
    }
    assert.ok(count(g.mist)<=(touch?32:56));assert.ok(count(g.marks)<=(touch?160:320));
  }
});
test("smoke beside the camera fades the same on a hill as at sea level",()=>{
  const strongest=base=>{
    const g=game(true), {P,env,mist}=g;
    env.surfH=()=>base;
    for(let i=0;i<30;i++){
      P.x+=P.vx/60;P.z+=P.vz/60;
      env.camera.position.set(P.x,base+.6,P.z-1.5);
      g.placeCarMesh(1/60);g.syncRenderView();
    }
    const c=mist.geometry.attributes.color;let max=0;
    for(let i=0;i<count(mist);i++)max=Math.max(max,c.getW(4*i));
    assert.ok(max>0);
    return [count(mist),max.toFixed(4)];
  };
  assert.deepEqual(strongest(60),strongest(0));
});
