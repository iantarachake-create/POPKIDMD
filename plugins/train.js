'use strict';

// Rail Driver — realistic train-driving mini-app.   .train   (aliases: .trains, .raildriver, .rail)
// Needs lib/WABuilder.js exporting  sendHtmlView(sock, jid, html, { quoted })

const { cmd } = require('../arslan');

const HTML_APP = `<html><head><meta name="viewport" content="width=device-width,initial-scale=1"><style>
*{box-sizing:border-box}html,body{margin:0;width:100%;background:transparent;font-family:Arial,sans-serif;overflow:hidden}
body{padding:10px}
.card{max-width:360px;margin:0 auto;padding:8px;border-radius:16px;background:#12161c;box-shadow:0 8px 24px #000a,0 0 0 1px #ffffff14 inset}
canvas{width:100%;display:block;border-radius:10px;touch-action:none}
.ctl{display:flex;gap:6px;margin-top:8px;align-items:center;justify-content:space-between}
.g{display:flex;align-items:center;gap:4px;font-size:10px;color:#9aa6b4;font-weight:700;letter-spacing:1px}
button{padding:10px 14px;border-radius:10px;background:#252d38;color:#e8eef5;font-size:16px;font-weight:700;border:1px solid #3a4656}
button:active{transform:scale(.94);background:#2f3a49}
#hn{font-size:11px;letter-spacing:1px;background:#8a5a12;padding:10px 12px}
</style></head><body><div class="card"><canvas id="c" width="640" height="400"></canvas>
<div class="ctl"><div class="g">POWER<button id="pm">-</button><button id="pp">+</button></div>
<div class="g">BRAKE<button id="bm">-</button><button id="bp">+</button></div>
<button id="hn">HORN</button></div></div>
<script>(function(){
var cv=document.getElementById('c'),x=cv.getContext('2d'),W=640,H=400,RY=330,FX=460,SC=4;
var ST=[['RIVERSIDE',400],['OAKFIELD',1400],['HIGHGATE',2500],['CENTRAL',3600]].map(function(a){return{n:a[0],s:a[1],m:a[1]+100}});
var END=3700,p,v,P,B,rot,si,score,pen,dwell,doors,stopT,res,t=0,msg='',msgT=0,horn=0,over=false,state='start';
function reset(){p=0;v=0;P=0;B=0;rot=0;si=0;score=0;pen=0;dwell=0;doors=0;stopT=0;res=[];msg='';state='run'}
reset();state='start';
function hash(n){var s=Math.sin(n*127.1)*43758.5453;return s-Math.floor(s)}
function lim(q){var l=120;for(var i=0;i<4;i++){var m=ST[i].m;if(q>m-450&&q<m-200)l=Math.min(l,80);if(q>m-200&&q<m+40)l=Math.min(l,40)}return l}
function mixc(a,b,k){return 'rgb('+a.map(function(c,i){return Math.round(c+(b[i]-c)*k)}).join(',')+')'}
function tx(s,X,Y,z,c,al){x.font='bold '+z+'px Arial,sans-serif';x.fillStyle=c;x.textAlign=al||'left';x.fillText(s,X,Y)}
function rr(X,Y,w,h,r){x.beginPath();x.moveTo(X+r,Y);x.arcTo(X+w,Y,X+w,Y+h,r);x.arcTo(X+w,Y+h,X,Y+h,r);x.arcTo(X,Y+h,X,Y,r);x.arcTo(X,Y,X+w,Y,r);x.closePath()}
function circ(X,Y,r){x.beginPath();x.arc(X,Y,r,0,6.3);x.fill()}

function sky(k){
var g=x.createLinearGradient(0,0,0,290);g.addColorStop(0,mixc([62,118,205],[52,48,102],k));g.addColorStop(1,mixc([196,226,246],[255,176,108],k));
x.fillStyle=g;x.fillRect(0,0,W,300);
var sx=430,sy=150+k*95,r=x.createRadialGradient(sx,sy,2,sx,sy,95);
r.addColorStop(0,'rgba(255,248,210,.95)');r.addColorStop(.15,'rgba(255,225,150,.55)');r.addColorStop(1,'rgba(255,200,120,0)');
x.fillStyle=r;x.fillRect(sx-100,sy-100,200,200);
x.fillStyle='rgba(255,'+Math.round(255-k*55)+','+Math.round(255-k*90)+',.72)';
for(var i=0;i<6;i++){var cx=((i*173-p*.2-t*4)%900+900)%900-130,cy=40+hash(i)*70,s=.7+hash(i+9)*.8;
for(var j=0;j<3;j++){x.beginPath();x.ellipse(cx+j*22*s,cy-(j==1?6:0)*s,26*s,11*s,0,0,6.3);x.fill()}}}

function ridge(f,base,amp,col,sd){
x.fillStyle=col;x.beginPath();x.moveTo(0,H);var o=p*SC*f;
for(var i=0;i<=W;i+=8){var u=i+o+sd*100;x.lineTo(i,base-(Math.sin(u*.011)*amp+Math.sin(u*.027+sd)*amp*.5+Math.sin(u*.061)*amp*.2))}
x.lineTo(W,H);x.fill()}

function trees(k){
var o=p*SC*.5,s=Math.floor(o/15);
for(var j=s-1;j<s+45;j++){var X=j*15-o,h=12+hash(j)*18;
x.fillStyle=mixc(hash(j+5)>.5?[38,84,52]:[48,98,58],[34,52,48],k);
x.beginPath();x.moveTo(X-6,286);x.lineTo(X,286-h);x.lineTo(X+6,286);x.fill()}}

function back(c){
var X0=FX+(c.s-p)*SC,L=440;if(X0>W+30||X0+L<-30)return;
x.fillStyle='#8c5b47';x.fillRect(X0+30,RY-120,250,96);
x.fillStyle='#74493a';for(var r=0;r<8;r++)x.fillRect(X0+30,RY-116+r*12,250,1);
x.fillStyle='#3e3532';x.fillRect(X0+24,RY-126,262,8);
for(var i=0;i<5;i++){x.fillStyle='#ffd98a';x.fillRect(X0+44+i*46,RY-104,24,28);x.fillStyle='#00000055';x.fillRect(X0+55+i*46,RY-104,2,28)}
x.fillStyle='#2a2320';x.fillRect(X0+150,RY-70,24,46);
x.fillStyle='#f4f4f0';circ(X0+162,RY-110,8);x.strokeStyle='#222';x.lineWidth=1;
x.beginPath();x.moveTo(X0+162,RY-110);x.lineTo(X0+162,RY-116);x.moveTo(X0+162,RY-110);x.lineTo(X0+166,RY-108);x.stroke();
x.fillStyle='#3f4650';x.fillRect(X0+8,RY-98,L-16,5);
for(var q=0;q<5;q++){x.fillStyle='#59616b';x.fillRect(X0+16+q*100,RY-93,3,69)}
[X0+110,X0+300].forEach(function(bx){x.fillStyle='#1a4f9a';x.fillRect(bx,RY-92,96,16);tx(c.n,bx+48,RY-80,10,'#fff','center')});
x.fillStyle='#fff3c4';for(var l=0;l<5;l++)circ(X0+60+l*90,RY-90,2.5)}

function front(c){
var X0=FX+(c.s-p)*SC,L=440;if(X0>W+30||X0+L<-30)return;
x.fillStyle='#9ba1a8';x.fillRect(X0,RY+16,L,22);
x.fillStyle='#d8b72c';x.fillRect(X0,RY+16,L,3);
x.fillStyle='#6d737a';x.fillRect(X0,RY+38,L,12);
x.fillStyle='rgba(0,0,0,.25)';x.fillRect(X0,RY+38,L,2);
var cl=['#c0392b','#2e86c1','#27ae60','#8e44ad','#d68910','#566573'];
for(var i=0;i<6;i++){var px=X0+40+i*62+hash(i+c.s)*20,f=RY+33,cc=cl[Math.floor(hash(i*3+c.s)*6)];
x.fillStyle='#262b33';x.fillRect(px-4,f-8,3,8);x.fillRect(px+1,f-8,3,8);
x.fillStyle=cc;rr(px-5,f-23,10,16,3);x.fill();
x.fillStyle=hash(i+c.s)>.5?'#e0b08a':'#8d5a3b';circ(px,f-27,4.5)}}

function track(){
var g=x.createLinearGradient(0,RY-12,0,RY+12);g.addColorStop(0,'#58534c');g.addColorStop(1,'#7d776e');
x.fillStyle=g;x.fillRect(0,RY-12,W,24);
var o=(p*SC)%14;x.fillStyle='#4a3f36';
for(var i=-1;i<W/14+2;i++){var s=i*14-o;x.beginPath();x.moveTo(s,RY-10);x.lineTo(s+6,RY-10);x.lineTo(s+3,RY+7);x.lineTo(s-3,RY+7);x.fill()}
x.fillStyle='#8a9098';x.fillRect(0,RY-10,W,2);
x.fillStyle='#d5dae0';x.fillRect(0,RY-1,W,2);x.fillStyle='#8f969e';x.fillRect(0,RY+1,W,2);
x.fillStyle='rgba(0,0,0,.35)';x.fillRect(0,RY+3,W,3)}

function cat(){
x.strokeStyle='#2b2f35';x.lineWidth=1.2;x.beginPath();x.moveTo(0,RY-98);x.lineTo(W,RY-98);x.stroke();
var a=Math.floor((p-130)/60),b=Math.ceil((p+50)/60);
for(var j=a;j<=b;j++){
var mx=FX+(j*60-p)*SC,nx=mx+240;
x.fillStyle='#4d535b';x.fillRect(mx-2,RY-116,4,116);x.fillRect(mx-2,RY-114,20,3);
x.strokeStyle='#3a3f46';x.lineWidth=1;x.beginPath();x.moveTo(mx+18,RY-113);x.quadraticCurveTo((mx+nx)/2+18,RY-90,nx+18,RY-113);x.stroke();
for(var d=1;d<4;d++){var u=d/4,yc=(1-u)*(1-u)*(RY-113)+2*u*(1-u)*(RY-90)+u*u*(RY-113),xx=mx+18+240*u;x.beginPath();x.moveTo(xx,yc);x.lineTo(xx,RY-98);x.stroke()}}}

function wh(cx){
var cy=RY-7;x.fillStyle='#14171c';circ(cx,cy,7);x.strokeStyle='#8d959e';x.lineWidth=1.5;x.beginPath();x.arc(cx,cy,5.2,0,6.3);x.stroke();
x.lineWidth=1;for(var i=0;i<4;i++){var a=rot+i*1.5708;x.beginPath();x.moveTo(cx,cy);x.lineTo(cx+Math.cos(a)*5,cy+Math.sin(a)*5);x.stroke()}
x.fillStyle='#c3c9d0';circ(cx,cy,1.6)}

function vehicle(X0,w,loco,k,idx){
wh(X0+14);wh(X0+26);wh(X0+w-26);wh(X0+w-14);
x.save();x.translate(0,Math.sin(t*8+idx*2)*Math.min(v,30)*.012);
x.fillStyle='#1d2127';x.fillRect(X0+4,RY-16,w-8,8);
var g=x.createLinearGradient(0,RY-60,0,RY-14);g.addColorStop(0,'#f1f4f8');g.addColorStop(.45,'#d5dbe3');g.addColorStop(1,'#8e98a6');
x.fillStyle=g;
if(loco){x.beginPath();x.moveTo(X0,RY-14);x.lineTo(X0,RY-54);x.quadraticCurveTo(X0,RY-60,X0+6,RY-60);x.lineTo(FX-30,RY-60);x.lineTo(FX-8,RY-44);x.quadraticCurveTo(FX,RY-40,FX,RY-32);x.lineTo(FX,RY-14);x.closePath();x.fill()}
else{rr(X0,RY-60,w,46,6);x.fill()}
x.fillStyle='#1c5fc2';x.fillRect(X0,RY-28,w-2,5);x.fillStyle='#e8a02b';x.fillRect(X0,RY-22,w-2,2);
x.fillStyle='#9ea7b3';x.fillRect(X0+8,RY-64,w-30,4);
var lit=.3+k*.7,gl=mixc([66,90,120],[255,214,140],lit);
if(loco){
x.fillStyle='#69727e';for(var i=0;i<7;i++)x.fillRect(X0+8+i*5,RY-50,3,18);
x.fillStyle='#1b2430';x.beginPath();x.moveTo(FX-46,RY-54);x.lineTo(FX-30,RY-54);x.lineTo(FX-12,RY-42);x.lineTo(FX-12,RY-37);x.lineTo(FX-46,RY-37);x.closePath();x.fill();
x.fillStyle='rgba(255,255,255,.22)';x.beginPath();x.moveTo(FX-40,RY-54);x.lineTo(FX-33,RY-54);x.lineTo(FX-44,RY-37);x.lineTo(FX-46,RY-37);x.fill();
tx('RD 401',X0+36,RY-17,6,'#2a313b');
x.strokeStyle='#30343a';x.lineWidth=2;x.beginPath();x.moveTo(FX-52,RY-64);x.lineTo(FX-42,RY-82);x.lineTo(FX-32,RY-64);x.moveTo(FX-42,RY-82);x.lineTo(FX-42,RY-98);x.stroke();
x.fillStyle='#30343a';x.fillRect(FX-50,RY-99,16,2);
x.fillStyle='#fff6cf';circ(FX-3,RY-30,3.2);x.fillStyle='#ff4a3a';circ(FX-3,RY-22,1.8)}
else{
for(var d=0;d<2;d++){var dx=d?X0+w-18:X0+6;x.fillStyle='#7f8998';x.fillRect(dx,RY-54,12,38);x.fillStyle=gl;x.fillRect(dx+2,RY-51,8,12);
if(doors>0){x.fillStyle='#ffcf86';x.fillRect(dx+6-4*doors,RY-52,8*doors,36)}}
for(var i=0;i<3;i++){var wx=X0+24+i*17;x.fillStyle=gl;x.fillRect(wx,RY-52,13,15);
x.fillStyle='rgba(30,22,16,.55)';if(hash(idx*7+i)>.35){circ(wx+6,RY-43,2.6);x.fillRect(wx+3,RY-40,7,3)}
x.fillStyle='rgba(255,255,255,.28)';x.beginPath();x.moveTo(wx+2,RY-37);x.lineTo(wx+8,RY-52);x.lineTo(wx+11,RY-52);x.lineTo(wx+5,RY-37);x.fill()}}
x.restore()}

function train(k){
x.fillStyle='rgba(0,0,0,.32)';x.fillRect(FX-377,RY+2,380,5);
for(var i=3;i>=1;i--)vehicle(FX-80-i*99,96,false,k,i);
x.fillStyle='#22262c';x.fillRect(FX-83,RY-24,5,4);for(var q=1;q<=3;q++)x.fillRect(FX-80-q*99-3,RY-24,6,4);
vehicle(FX-80,80,true,k,0);
if(horn>0){tx('TOOT TOOT',FX-40,RY-118,13,'rgba(255,230,120,'+Math.min(1,horn)+')','center')}}

function fence(){
var o=p*SC*1.6;x.fillStyle='#2e241b';x.fillRect(0,RY+60,W,3);x.fillRect(0,RY+70,W,3);
var s=Math.floor(o/60);for(var j=s-1;j<s+12;j++){var X=j*60-o;x.fillRect(X,RY+54,5,28)}}

var SG=[[0,120]];ST.forEach(function(c){SG.push([c.m-450,80],[c.m-200,40],[c.m+40,120])});
function signs(){
SG.forEach(function(s){var X=FX+(s[0]-p)*SC;if(X<-20||X>W+20)return;
x.fillStyle='#555c64';x.fillRect(X-1.5,RY+14,3,40);
x.fillStyle='#fff';circ(X,RY+10,11);x.strokeStyle='#d62828';x.lineWidth=3;x.beginPath();x.arc(X,RY+10,9.5,0,6.3);x.stroke();
tx(String(s[1]),X,RY+14,10,'#111','center')})}

function stopBoard(){
var c=ST[si];if(!c)return;var X=FX+(c.m+2-p)*SC;if(X<-30||X>W+30)return;
x.fillStyle='#555c64';x.fillRect(X-1.5,RY-14,3,46);
x.fillStyle='#f2c200';rr(X-4,RY-20,46,22,3);x.fill();x.strokeStyle='#111';x.lineWidth=1.5;x.stroke();
tx('< STOP',X+19,RY-5,11,'#111','center')}

function beam(k){
var a=.12+k*.35,g=x.createLinearGradient(FX,0,FX+170,0);g.addColorStop(0,'rgba(255,244,200,'+a+')');g.addColorStop(1,'rgba(255,244,200,0)');
x.fillStyle=g;x.beginPath();x.moveTo(FX,RY-31);x.lineTo(FX+170,RY-52);x.lineTo(FX+170,RY-4);x.lineTo(FX,RY-28);x.fill()}

function dial(){
var cx=62,cy=338,r=42,kmh=v*3.6;
x.fillStyle='rgba(8,12,18,.85)';circ(cx,cy,r+7);x.strokeStyle='#2c3948';x.lineWidth=2;x.beginPath();x.arc(cx,cy,r+7,0,6.3);x.stroke();
var L=lim(p);
for(var k=0;k<=140;k+=10){var a=(135+k/140*270)*Math.PI/180,l=k%20==0?8:4;
x.strokeStyle=k>=L+10?'#e5484d':'#cfd8e3';x.lineWidth=1.3;x.beginPath();x.moveTo(cx+Math.cos(a)*(r-l),cy+Math.sin(a)*(r-l));x.lineTo(cx+Math.cos(a)*r,cy+Math.sin(a)*r);x.stroke();
if(k%40==0)tx(String(k),cx+Math.cos(a)*(r-17),cy+Math.sin(a)*(r-17)+3,8,'#9fb0c2','center')}
var na=(135+Math.min(kmh,140)/140*270)*Math.PI/180;
x.strokeStyle='#ff9d2e';x.lineWidth=2;x.beginPath();x.moveTo(cx,cy);x.lineTo(cx+Math.cos(na)*(r-6),cy+Math.sin(na)*(r-6));x.stroke();
x.fillStyle='#ddd';circ(cx,cy,3);
tx(String(Math.round(kmh)),cx,cy+22,14,over?'#ff5a5f':'#fff','center');tx('km/h',cx,cy+31,7,'#8fa0b3','center')}

function notch(X,Y,n,max,col,lab){
tx(lab,X,Y-8,8,'#9fb0c2','left');
for(var i=0;i<max;i++){x.fillStyle=i<n?col:'rgba(255,255,255,.14)';x.fillRect(X+i*14,Y-4,11,9)}}

function hud(){
x.fillStyle='rgba(8,12,18,.72)';x.fillRect(0,0,W,30);
var c=ST[Math.min(si,3)],dist=Math.max(0,Math.round(c.m-p));
tx('NEXT  '+c.n,12,20,13,'#fff');tx(dist+' m',250,20,13,dist<150?'#ffd24a':'#9fe3ff');
tx('SCORE '+Math.max(0,score-Math.round(pen)),W-12,20,13,'#fff','right');
var L=lim(p),bl=over&&Math.floor(t*4)%2==0;
x.fillStyle='#fff';circ(600,64,21);x.strokeStyle=bl?'#ffd24a':'#d62828';x.lineWidth=4;x.beginPath();x.arc(600,64,18.5,0,6.3);x.stroke();
tx(String(L),600,70,17,'#111','center');
dial();notch(500,382,P,4,'#4cd37b','POWER');notch(572,382,B,3,'#ff5a5f','BRAKE');
if(msgT>0){x.globalAlpha=Math.min(1,msgT);x.fillStyle='rgba(8,12,18,.8)';rr(120,50,400,34,8);x.fill();tx(msg,320,73,16,'#ffe08a','center');x.globalAlpha=1}}

function panel(title,lines,foot){
x.fillStyle='rgba(6,9,14,.82)';x.fillRect(0,0,W,H);
tx(title,320,100,32,'#ffb347','center');
lines.forEach(function(l,i){tx(l,320,150+i*28,15,'#dfe8f1','center')});
tx(foot,320,350,17,'#4cd37b','center')}

function vign(){var g=x.createRadialGradient(320,200,150,320,200,420);g.addColorStop(0,'rgba(0,0,0,0)');g.addColorStop(1,'rgba(0,0,0,.45)');x.fillStyle=g;x.fillRect(0,0,W,H)}

function draw(){
var k=Math.min(1,p/END);
sky(k);
ridge(.05,238,26,mixc([128,150,186],[150,110,140],k),1);
ridge(.12,252,22,mixc([96,124,150],[110,84,112],k),7);
ridge(.3,268,14,mixc([70,112,76],[64,76,70],k),3);
trees(k);
var g=x.createLinearGradient(0,282,0,H);g.addColorStop(0,mixc([84,128,66],[86,92,62],k));g.addColorStop(1,mixc([44,76,40],[34,48,38],k));
x.fillStyle=g;x.fillRect(0,282,W,H-282);
ST.forEach(back);track();cat();train(k);ST.forEach(front);fence();signs();stopBoard();beam(k);
x.fillStyle='rgba(255,120,40,'+(k*.12)+')';x.fillRect(0,0,W,H);
vign();hud();
if(state==='start')panel('RAIL DRIVER',['POWER + pulls away, BRAKE + slows you down','Stop with the nose at the yellow STOP board','Obey the speed limit signs','4 stations  -  closer stop = more points'],'TAP TO START');
if(state==='end'){var tot=Math.max(0,score-Math.round(pen)),gr=tot>=360?'S':tot>=300?'A':tot>=220?'B':'C';
panel('JOURNEY COMPLETE',ST.map(function(c,i){return c.n+':  '+(res[i]==null?0:res[i])+' pts'}).concat(['Speeding penalty: -'+Math.round(pen),'TOTAL '+tot+'   GRADE '+gr]),'TAP TO PLAY AGAIN')}}

function nextSt(){if(si>=3){state='end';return}si++;state='run';B=0;P=0;stopT=0}
function upd(dt){
t+=dt;if(horn>0)horn-=dt;if(msgT>0)msgT-=dt;
if(state==='run'||state==='dwell'){
var a=state==='dwell'?0:P*.25*(1-v/36),b=state==='dwell'?1.4:B*.45,d=.01+.00006*v*v;
v=Math.max(0,v+(a-b-d)*dt);p+=v*dt;rot+=v*dt*.6}
if(state==='run'){
var l=lim(p);over=v*3.6>l+2;if(over)pen+=dt*2;
var c=ST[si],e=p-c.m;
if(v<.15)stopT+=dt;else stopT=0;
if(stopT>.8&&e>-16){var pts=e>16?0:Math.round(Math.max(0,100-Math.abs(e)*6));score+=pts;res.push(pts);
msg=pts>90?'PERFECT STOP  +'+pts:pts>0?'Stopped  +'+pts:'Overshot the platform  +0';msgT=3;state='dwell';dwell=4.5;stopT=0}
else if(stopT>2&&e<-16){msg='Pull forward to the STOP board';msgT=1.5;stopT=0}
else if(e>35){res.push(0);msg='Missed '+c.n;msgT=3;nextSt()}}
else if(state==='dwell'){
dwell-=dt;doors=dwell<1?Math.max(0,dwell):Math.min(1,doors+dt*.8);
if(dwell<=0){doors=0;nextSt()}}}

function ctl(id,fn){document.getElementById(id).addEventListener('pointerdown',function(e){e.preventDefault();if(state==='run')fn()})}
ctl('pp',function(){P=Math.min(4,P+1);B=0});
ctl('pm',function(){P=Math.max(0,P-1)});
ctl('bp',function(){B=Math.min(3,B+1);P=0});
ctl('bm',function(){B=Math.max(0,B-1)});
document.getElementById('hn').addEventListener('pointerdown',function(e){e.preventDefault();horn=1.2});
cv.addEventListener('pointerdown',function(){if(state==='start'||state==='end')reset()});

var last=0;
function loop(ts){var dt=Math.min(.05,(ts-last)/1000||0);last=ts;upd(dt);draw();requestAnimationFrame(loop)}
requestAnimationFrame(loop);
})();</script></body></html>`;

cmd({
    pattern: 'train',
    name: 'train',
    alias: ['trains', 'raildriver', 'rail'],
    category: 'Fun',
    desc: 'Drive a realistic train between stations — stop on the mark!',
    filename: __filename
}, async (sock, m) => {
    let sendHtmlView;
    try {
        ({ sendHtmlView } = require('../lib/WABuilder'));
    } catch (_) { /* helper not installed */ }

    if (typeof sendHtmlView !== 'function') {
        return m.reply('❌ The mini-app helper is missing.\nAdd *lib/WABuilder.js* (it must export `sendHtmlView`) and try again.');
    }

    try {
        await sendHtmlView(sock, m.chat, HTML_APP, { quoted: m.raw });
    } catch (e) {
        console.error('Train mini-app failed:', e.message);
        await m.reply("❌ Mini-app couldn't render on this client.").catch(() => {});
    }
});
