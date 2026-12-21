// Slime Quest shop gear as small 3D models (our own, made from three.js primitives).
// Every builder returns a THREE.Group in "fit space":
//   slingshots: held in the hand: handle along +Y from the grip (origin), fork opening upward
//   hats:       origin = the very top of the head, +Y up, +Z = the face's forward, sized for a head 1 unit wide
//   suits:      origin = middle of the chest, +Y up, +Z forward, sized for a torso 1 unit wide
// bake-heroes.html scales and places them per hero; the same models are photographed for the shop icons.
import * as THREE from "three";
import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js";

const mat=(color,o={})=>new THREE.MeshStandardMaterial({ color, roughness:o.r??0.65, metalness:o.m??0, ...(o.extra||{}) });
const mesh=(geo,m,pos,rot,scale)=>{ const x=new THREE.Mesh(geo,m); if (pos) x.position.set(...pos); if (rot) x.rotation.set(...rot); if (scale) x.scale.set(...scale); return x; };
const cyl=(r1,r2,h,seg=12)=>new THREE.CylinderGeometry(r1,r2,h,seg);
const sph=(r,w=16,h=12)=>new THREE.SphereGeometry(r,w,h);
// a tube through points (for bands and handles)
const tube=(pts,r,seg=24)=>new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts.map(p=>new THREE.Vector3(...p))),seg,r,8,false);

// ---------------------------------------------------------------- slingshots
// fork: a stick from (0,y0) up to the split, then two prongs; band between the prong tips, pouch hanging back
function forkSling({ wood, prong, band, pouch, r=0.045, rp=0.038, h=0.3, spread=0.11, ph=0.3, tip=null, grip=null }){
  const g=new THREE.Group();
  g.add(mesh(cyl(r*0.9,r,h,10),wood,[0,h/2,0]));
  const tips=[];
  for (const s of [-1,1]){
    const a=s*0.55, len=ph, cx=Math.sin(a)*len/2, cy=h+Math.cos(a)*len/2;
    g.add(mesh(cyl(rp*0.85,rp,len,10),prong||wood,[cx,cy,0],[0,0,-a]));
    tips.push([Math.sin(a)*len,h+Math.cos(a)*len,0]);
    if (tip) g.add(tip(Math.sin(a)*len,h+Math.cos(a)*len));
  }
  g.add(mesh(sph(r*1.05,10,8),prong||wood,[0,h,0]));
  if (grip) g.add(grip(h));
  // band: tip → pouch (pulled a little back) → tip
  const [l,rr]=tips, py=h+ph*0.45;
  g.add(mesh(tube([l,[l[0]*0.45,py+0.02,-0.12],[0,py,-0.2]],0.018),band));
  g.add(mesh(tube([rr,[rr[0]*0.45,py+0.02,-0.12],[0,py,-0.2]],0.018),band));
  g.add(mesh(new RoundedBoxGeometry(0.08,0.06,0.04,2,0.014),pouch,[0,py,-0.2]));
  return g;
}
export const SLINGS={
  // a knobbly twig with a leaf, string band
  twig(){ const wood=mat(0x8a5a35,{ r:0.9 }); const g=forkSling({ wood, band:mat(0xd9c7a3), pouch:mat(0x9b7a52), r:0.036, rp:0.03, h:0.28, ph:0.28 });
    for (const [y,a] of [[0.12,0.6],[0.22,-0.5]]) g.add(mesh(cyl(0.012,0.018,0.06,6),wood,[Math.sign(a)*0.03,y,0],[0,0,a*1.6]));
    const leaf=mesh(sph(0.045,10,6),mat(0x5fb04a),[0.06,0.2,0.02],[0,0,-0.6],[1,0.45,0.25]); g.add(leaf); return g; },
  // smooth oak, leather-wrapped grip, brown leather pouch
  oak(){ const wood=mat(0xc68a4e,{ r:0.55 }); return forkSling({ wood, band:mat(0xe5484d), pouch:mat(0x6b4328), r:0.05, rp:0.043,
    grip:h=>{ const gg=new THREE.Group(); for (let i=0;i<4;i++) gg.add(mesh(new THREE.TorusGeometry(0.052,0.012,6,14),mat(0x6b4328),[0,0.05+i*0.055,0],[Math.PI/2,0,0.2])); return gg; } }); },
  // squishy pink rubber with ball tips and a big candy-striped band
  bouncy(){ const pink=mat(0xff7eb6,{ r:0.35 }); return forkSling({ wood:pink, prong:mat(0xff9fcb,{ r:0.35 }), band:mat(0x7ad0ff,{ r:0.3 }), pouch:mat(0xffd447,{ r:0.4 }), r:0.06, rp:0.05, h:0.28, spread:0.13,
    tip:(x,y)=>mesh(sph(0.07,14,10),mat(0xffd447,{ r:0.3 }),[x,y,0]) }); },
  // shiny gold, a star at the fork
  star(){ const gold=mat(0xffc531,{ r:0.3, m:0.2 }); const g=forkSling({ wood:gold, band:mat(0xff7eb6), pouch:mat(0x7c5cff), r:0.048, rp:0.04,
    tip:(x,y)=>mesh(sph(0.032,10,8),mat(0xfff2a8,{ r:0.3, m:0.1 }),[x,y,0]) });
    const sh=new THREE.Shape(); for (let i=0;i<10;i++){ const a=Math.PI/2+i*Math.PI/5, R=i%2?0.045:0.11; i?sh.lineTo(Math.cos(a)*R,Math.sin(a)*R):sh.moveTo(Math.cos(a)*R,Math.sin(a)*R); }
    const star=mesh(new THREE.ExtrudeGeometry(sh,{ depth:0.04, bevelEnabled:true, bevelSize:0.012, bevelThickness:0.012, bevelSegments:2 }),mat(0xffe066,{ r:0.3, m:0.15 }),[0,0.3,0.04]);
    star.geometry.translate(0,0,-0.02); g.add(star); return g; },
  // rainbow-striped prongs and handle, glittery purple pouch
  rainbow(){ const g=new THREE.Group(), cols=[0xe5484d,0xff9f43,0xffd447,0x4cbb6c,0x4aa8ff,0x7c5cff], h=0.3;
    cols.forEach((c,i)=>g.add(mesh(cyl(0.05,0.05,h/6,12),mat(c,{ r:0.4 }),[0,h/12+i*h/6,0])));
    const tips=[];
    for (const s of [-1,1]){ const a=s*0.55, len=0.3; for (let i=0;i<6;i++){ const t=(i+0.5)/6; g.add(mesh(cyl(0.043,0.043,len/6,10),mat(cols[5-i],{ r:0.4 }),[Math.sin(a)*len*t,h+Math.cos(a)*len*t,0],[0,0,-a])); }
      tips.push([Math.sin(a)*len,h+Math.cos(a)*len,0]); g.add(mesh(sph(0.05,12,8),mat(0xffffff,{ r:0.2, extra:{ emissive:0xfff2a8, emissiveIntensity:0.4 } }),tips[tips.length-1])); }
    g.add(mesh(sph(0.055,10,8),mat(0x7c5cff),[0,h,0]));
    const band=mat(0xffffff), py=h+0.3*0.45;
    for (const t of tips) g.add(mesh(tube([t,[t[0]*0.45,py+0.02,-0.12],[0,py,-0.2]],0.018),band));
    g.add(mesh(new RoundedBoxGeometry(0.085,0.065,0.045,2,0.016),mat(0x7c5cff,{ r:0.35, m:0.1 }),[0,py,-0.2]));
    return g; },
};

// ---------------------------------------------------------------- hats (head 1 unit wide; origin = top of the head)
// a dome that sits ON the head: a sphere cap whose rim is at y=-drop, radius = rad
const dome=(rad,drop,m,thetaLen=Math.PI*0.55)=>{ const d=mesh(new THREE.SphereGeometry(rad,28,16,0,Math.PI*2,0,thetaLen),m); d.position.y=-drop+(-Math.cos(thetaLen)*rad); d.position.y=-drop-Math.cos(thetaLen)*rad; return d; };
export const HATS={
  // red batting helmet: shiny dome, ear flap on one side, short brim at the front
  ballcap(){ const g=new THREE.Group(), red=mat(0xe5484d,{ r:0.25 }), dark=mat(0xb8323a,{ r:0.35 });
    g.add(dome(0.6,0.3,red));
    const flap=mesh(new RoundedBoxGeometry(0.08,0.36,0.3,2,0.04),red,[0.56,-0.34,-0.02]); g.add(flap);
    g.add(mesh(sph(0.07,10,8),mat(0x2b3440),[0.6,-0.3,-0.02],null,[0.4,1,1]));
    const brim=mesh(cyl(0.4,0.4,0.07,24),dark,[0,-0.27,0.52],[0.12,0,0],[1,1,0.8]); g.add(brim);
    g.add(mesh(sph(0.06,10,8),dark,[0,0.27,0]));
    return g; },
  // blue bike helmet: long, pointy at the back, dark vents, chin straps
  bike(){ const g=new THREE.Group(), blue=mat(0x4aa8ff,{ r:0.3 }), dark=mat(0x2b3440,{ r:0.6 });
    const shell=dome(0.62,0.28,blue); shell.scale.set(1,0.9,1.18); g.add(shell);
    const tail=mesh(new THREE.ConeGeometry(0.22,0.4,16),blue,[0,-0.02,-0.66],[-Math.PI/2+0.35,0,0]); g.add(tail);
    for (const x of [-0.22,0,0.22]) g.add(mesh(new RoundedBoxGeometry(0.09,0.05,0.42,2,0.02),dark,[x,0.26,0.02],[0,0,x*-0.6]));
    for (const s of [-1,1]) g.add(mesh(tube([[s*0.5,-0.3,0.05],[s*0.46,-0.65,0.15],[s*0.2,-0.95,0.32]],0.022),dark));
    g.add(mesh(new THREE.BoxGeometry(0.5,0.04,0.12),mat(0xffd447),[0,-0.08,0.62],[0.2,0,0]));
    return g; },
  // a steel kitchen colander: holes, a rim, two little handles
  colander(){ const g=new THREE.Group(), steel=mat(0xdfe6ec,{ r:0.3, m:0.25 }), hole=mat(0x3d4a5c,{ r:0.8 });
    g.add(dome(0.6,0.26,steel));
    for (let ring=0;ring<3;ring++){ const el=0.22+ring*0.34, n=[5,9,12][ring];
      for (let i=0;i<n;i++){ const az=i/n*Math.PI*2+ring*0.3; const R=0.6, y=-0.26-Math.cos(Math.PI*0.55)*R;
        const p=new THREE.Vector3(Math.sin(el)*Math.cos(az),Math.cos(el),Math.sin(el)*Math.sin(az)).multiplyScalar(R); p.y+=y;
        const hcap=mesh(sph(0.04,8,6),hole); hcap.position.copy(p.clone().sub(new THREE.Vector3(0,y,0)).multiplyScalar(0.985).add(new THREE.Vector3(0,y,0))); g.add(hcap); } }
    g.add(mesh(new THREE.TorusGeometry(0.6,0.045,8,32),steel,[0,-0.28,0],[Math.PI/2,0,0]));
    for (const s of [-1,1]) g.add(mesh(new THREE.TorusGeometry(0.11,0.03,8,16,Math.PI),steel,[s*0.68,-0.24,0],[0,Math.PI/2,s>0?-Math.PI/2:Math.PI/2]));
    return g; },
  // an upside-down saucepan with a long black handle sticking out to the side
  pot(){ const g=new THREE.Group(), steel=mat(0xc3ccd5,{ r:0.3, m:0.25 }), black=mat(0x2b3440,{ r:0.5 });
    g.add(mesh(cyl(0.6,0.62,0.55,28),steel,[0,-0.05,0]));
    g.add(mesh(new THREE.TorusGeometry(0.62,0.045,8,32),steel,[0,-0.33,0],[Math.PI/2,0,0]));
    g.add(mesh(cyl(0.6,0.6,0.02,28),mat(0xd6dde3,{ r:0.3, m:0.25 }),[0,0.23,0]));
    g.add(mesh(new RoundedBoxGeometry(0.75,0.11,0.14,2,0.05),black,[0.95,-0.06,0],[0,0,0.12]));
    g.add(mesh(new THREE.TorusGeometry(0.05,0.018,6,12),steel,[1.28,-0.02,0],[Math.PI/2,0,0]));
    return g; },
};

// ---------------------------------------------------------------- suits (torso 1 unit wide; origin = middle of the chest)
const tuft=(m,x,y,z)=>mesh(sph(0.045,8,6),m,[x,y,z],null,[1,1,0.5]);
export const SUITS={
  // two couch cushions, front and back, tied on with straps, button tufts
  cushion(){ const g=new THREE.Group(), fab=mat(0xd9824f,{ r:0.95 }), btn=mat(0xa65a30,{ r:0.8 }), strap=mat(0x6b4328,{ r:0.8 });
    for (const z of [1,-1]){ const c=mesh(new RoundedBoxGeometry(0.98,0.9,0.26,4,0.11),fab,[0,-0.05,z*0.5]); g.add(c);
      for (const [x,y] of [[-0.24,0.15],[0.24,0.15],[-0.24,-0.25],[0.24,-0.25]]) g.add(tuft(btn,x,y,z*0.64)); }
    for (const s of [-1,1]) g.add(mesh(new RoundedBoxGeometry(0.1,0.1,1.05,2,0.03),strap,[s*0.38,0.32,0]));
    return g; },
  // a big green turtle shell on the back, cream belly plate, straps
  turtle(){ const g=new THREE.Group(), green=mat(0x5aa54a,{ r:0.6 }), dark=mat(0x3f8a36,{ r:0.6 }), cream=mat(0xe8d9a0,{ r:0.7 });
    const shell=mesh(new THREE.SphereGeometry(0.62,28,16,0,Math.PI*2,0,Math.PI*0.5),green,[0,-0.05,-0.42],[-Math.PI/2,0,0],[1.02,0.62,1.05]); g.add(shell);
    g.add(mesh(new THREE.TorusGeometry(0.62,0.06,8,32),cream,[0,-0.05,-0.42],null,[1.02,1.05,1]));
    for (const [x,y] of [[0,0.02],[-0.32,0.2],[0.32,0.2],[-0.32,-0.28],[0.32,-0.28],[0,0.42],[0,-0.48]]){
      const p=mesh(cyl(0.15,0.15,0.04,6),dark,[x,y-0.05,-0.42-Math.sqrt(Math.max(0,0.36-x*x-y*y))*0.62-0.02],[Math.PI/2,0,0]); g.add(p); }
    const belly=mesh(new RoundedBoxGeometry(0.62,0.78,0.1,3,0.05),cream,[0,-0.05,0.47]); g.add(belly);
    for (const y of [0.15,-0.2]) g.add(mesh(new THREE.BoxGeometry(0.58,0.025,0.02),mat(0xc9b87a),[0,y-0.05,0.53]));
    for (const s of [-1,1]) g.add(mesh(new RoundedBoxGeometry(0.1,0.1,0.95,2,0.03),mat(0x8a5a35),[s*0.36,0.3,0]));
    return g; },
  // a big fluffy pillow in front and one behind, blue and pink stripes, tied with a rope
  pillow(){ const g=new THREE.Group(), white=mat(0xfbfbff,{ r:0.95 }), blue=mat(0x9fc7ff,{ r:0.95 }), pink=mat(0xff9fc7,{ r:0.95 });
    for (const z of [1,-1]){ const p=mesh(new RoundedBoxGeometry(1.15,1.05,0.42,6,0.2),white,[0,-0.05,z*0.52]); g.add(p);
      g.add(mesh(new RoundedBoxGeometry(1.1,0.12,0.42,3,0.05),blue,[0,0.05,z*0.535]));
      g.add(mesh(new RoundedBoxGeometry(1.1,0.06,0.42,3,0.025),pink,[0,-0.12,z*0.535]));
      for (const x of [-0.55,0.55]) for (const y of [0.45,-0.55]) g.add(mesh(new THREE.ConeGeometry(0.06,0.12,8),white,[x*1.02,y,z*0.52],[0,0,x>0?-2.2:2.2])); }
    g.add(mesh(new THREE.TorusGeometry(0.66,0.035,8,32),mat(0xd9c7a3),[0,-0.3,0],[Math.PI/2,0,0],[1,0.9,1]));
    return g; },
  // see-through bubble wrap all around, full of little bubbles
  bubble(){ const g=new THREE.Group(), film=mat(0xbfe6ff,{ r:0.15, extra:{ transparent:true, opacity:0.5, depthWrite:false } }),
      bub=mat(0xffffff,{ r:0.1, extra:{ transparent:true, opacity:0.75, depthWrite:false } });
    g.add(mesh(cyl(0.6,0.62,1.0,32,1),film,[0,-0.05,0],null,[1,1,0.9]));
    for (let r=0;r<6;r++) for (let i=0;i<16;i++){ const a=(i+(r%2)*0.5)/16*Math.PI*2, y=0.38-r*0.17;
      g.add(mesh(sph(0.055,8,6),bub,[Math.sin(a)*0.62,y-0.05,Math.cos(a)*0.62*0.9])); }
    g.add(mesh(new THREE.TorusGeometry(0.61,0.02,6,32),mat(0x7cc0f0,{ r:0.3, extra:{ transparent:true, opacity:0.8 } }),[0,0.45,0],[Math.PI/2,0,0],[1,0.9,1]));
    return g; },
};
export const ITEMS={ sling:SLINGS, hat:HATS, suit:SUITS };
