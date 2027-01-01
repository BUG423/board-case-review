// Twin fixture, millimetres. +Y towards rear, +Z up. Front at Y<0.
// This is a fit study, not a production enclosure. The loose fit is unverified.
// "assembly", "exploded", "base", "lid", "panel", "pcb", "interfaces".
view_mode="assembly";
$fn=72;
W=50.8; D=30.48; T=1.6;
wall=2; play=0.5; floor_t=2; post=2.9; seat=post+T;
pin_r=1.25; pin_h=1.42; post_r=2.45;
roof=18.3; cover=2; stop=4.8;
face_h=18; face_t=2; front=-0.5;
slots=[[15.86,4,9.08,9],[25.86,4,9.08,9]];
holes=[[3.81,3.81,1.524],[46.99,3.81,1.524],[3.81,26.67,1.524],[46.99,26.67,1.524]];
sockets=[[20.32,5.08],[30.48,5.08]];
others=[[25.4,21.336],[25.4,12.954]];
body_w=8; body_h=8; nose=3.2; reach=3;
left=-play-wall; rear=D+play+wall; breadth=W-2*left;
front_edge=front-face_t-1.6;
eps=.01;
module base() {
  union(){
    translate([left,front_edge,-floor_t]) cube([breadth,rear-front_edge,floor_t]);
    for(x=[left,W+play]) translate([x,front_edge,-eps]) cube([wall,rear-front_edge,roof+eps]);
    translate([left,D+play,-eps]) cube([breadth,wall,roof+eps]);
    for(h=holes) translate([h[0],h[1],0]) {
      translate([0,0,-eps]) cylinder(r=post_r,h=post+eps);
      translate([0,0,post-eps]) cylinder(r=pin_r,h=pin_h+eps);
    }
    // The front plate slides down together with the PCB and both plugs.
    for(x=[1.0,W-5.0]) {
      translate([x,front_edge,-eps]) cube([4,1.4,2.35+eps]);
      translate([x,front+.2,-eps]) cube([4,1.4,2.35+eps]);
    }
  }
}
module lid() {
  union(){
    translate([left,front_edge,roof]) cube([breadth,rear-front_edge,cover]);
    for(h=holes) translate([h[0],h[1],stop]) difference(){
      cylinder(r=post_r,h=roof-stop+eps);
      translate([0,0,-eps]) cylinder(r=1.78,h=roof-stop+3*eps);
    }
    for(x=[1.0,W-5.0]) {
      translate([x,front_edge,roof-2]) cube([4,1.4,2+eps]);
      translate([x,front+.2,roof-2]) cube([4,1.4,2+eps]);
    }
    for(x=[-.25,W-1.25]) translate([x,D/2-2,roof-2]) cube([1.5,4,2+eps]);
    for(x=[10,W-14]) translate([x,D-1.25,roof-2]) cube([4,1.5,2+eps]);
  }
}
module pcb(){
  // Keep the top face at the exact socket datum in the CSG kernel.
  difference(){
    cube([W,D,seat]);
    translate([-eps,-eps,-1]) cube([W+2*eps,D+2*eps,post+1]);
    for(h=holes) translate([h[0],h[1],-eps]) cylinder(r=h[2],h=seat+2*eps);
  }
}
module panel(){
  translate([0,front,0]) rotate([90,0,0]) linear_extrude(height=face_t)
  difference(){
    square([W,face_h]);
    for(s=slots) translate([s[0],s[1]]) square([s[2],s[3]]);
  }
}
module interfaces(){
  for(p=sockets) translate([p[0]-body_w/2,-nose,seat]) cube([body_w,p[1]+reach+nose,body_h]);
  for(p=others) translate([p[0]-1.1,p[1]-3.2,seat]) cube([2.2,6.4,2]);
}
module assembly(lift){
  color("#203c53") base();
  translate([0,0,lift]) {
    color("#17836b") pcb();
    color("#e0a754") interfaces();
    color("#5bcfdd",.76) translate([0,-lift,0]) panel();
  }
  color("#97b7c9",.37) translate([0,0,2*lift]) lid();
}
if (view_mode=="assembly") assembly(0);
else if (view_mode=="exploded") assembly(21);
else if (view_mode=="base") base();
else if (view_mode=="lid") translate([0,0,-stop]) lid();
else if (view_mode=="panel") panel();
else if (view_mode=="pcb") pcb();
else if (view_mode=="interfaces") interfaces();
else assert(false,"Unknown view");
