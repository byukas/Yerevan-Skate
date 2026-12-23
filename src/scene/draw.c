// Purpose-built depth-buffer fallback. The input is the same instanced Three scene,
// not a 2D illustration. Coordinates in model commands are column-major matrices.
typedef unsigned int U;
typedef unsigned char B;
typedef struct {float x,y,z,u,v;} V;
typedef struct {float x,y,q,u,v;} P;
extern B __heap_base;
U heap(void){return (U)&__heap_base;}
static int W,H; static float S,HX,HY; static U *out; static float *D;
static float plane; static float *cam; static int stats,mirror;
static U *sky; static int rw,rh;
static U wet[4096],glowfx[4096],proxy[32000];

static float radial[512];
static const float NEAR=.106f;
static inline float mx(float a,float b){return a>b?a:b;}
static inline float mn(float a,float b){return a<b?a:b;}
static inline int sat(int v){return v<255?v:255;}
static inline U rgb(int r,int g,int b){return 0xff000000|sat(r)|(sat(g)<<8)|(sat(b)<<16);}
static inline int red(U a){return a&255;}
static inline int green(U a){return (a>>8)&255;}
static inline int blue(U a){return (a>>16)&255;}
static inline P project(V a){
 float q=1/a.z;
 return (P){HX+S*a.x*q,HY-S*a.y*q,q,a.u*q,a.v*q};
}
static inline V cut(V a,V b){
 float t=(NEAR-a.z)/(b.z-a.z);
 return (V){a.x+(b.x-a.x)*t,a.y+(b.y-a.y)*t,NEAR,a.u+(b.u-a.u)*t,a.v+(b.v-a.v)*t};
}
// Orthographic sunlight pass. Only selected nearby instanced casters are
// submitted. A texel is 1/6 m; the snapped origin keeps shadows anchored to
// the surveyed ground, independent of the camera yaw and the local grade.
#define SIDE 384
#define SCALE 6.f
#define SX .72f
#define SZ .42f
static int midday;
static float heights[SIDE*SIDE],fixedSun[SIDE*SIDE],baseX,baseZ,originX,originZ,eyeY;
static float ax,ay,az,bx,by,bz,cx0,cy0,cz0,sunX,sunY,sunZ;
static void caster(float* cmd){
 float* m=cmd+8;
 float X=(m[12]-SX*m[13])*SCALE-baseX;
 float Z=(m[14]-SZ*m[13])*SCALE-baseZ;
 float margin=cmd[5]*1.4f*SCALE;
 if(X<-margin||X>SIDE+margin||Z<-margin||Z>SIDE+margin)return;
 // Shelves share the opaque, distant facade silhouette for sunlight.
 U *g=(U*)(U)(cmd[11]==3?-cmd[4]:cmd[0]);
 U *tex=cmd[11]==2?(U*)(U)cmd[1]:0;
 float* buf=(float*)(g+2);
 P shade[192];
 for(int i=0;i<g[0];i++){
   float u=buf[0],v=buf[1],w=buf[2];
   float h=u*m[1]+v*m[5]+w*m[9];
   shade[i]=(P){X+SCALE*(u*m[0]+v*m[4]+w*m[8]-h*SX),
               Z+SCALE*(u*m[2]+v*m[6]+w*m[10]-h*SZ),m[13]+h,buf[3],buf[4]};
   buf+=5;
 }
 U* faces=(U*)buf;
 for(int i=0;i<g[1];i++,faces+=4){
   P a=shade[faces[0]],b=shade[faces[1]],c=shade[faces[2]];
   float dx=b.x-a.x,dy=b.y-a.y,ex=c.x-a.x,ey=c.y-a.y;
   float det=dx*ey-ex*dy;
   if(__builtin_fabsf(det)<.14f)continue;
   float inv=1/det;
   int l=mx(0,mn(a.x,mn(b.x,c.x))),r=mn(SIDE,mx(a.x,mx(b.x,c.x))+1);
   int t=mx(0,mn(a.y,mn(b.y,c.y))),end=mn(SIDE,mx(a.y,mx(b.y,c.y))+1);
   if(l>=r)continue;
   float k=ey*inv,kk=-dy*inv;
   for(int y=t;y<end;y++){
     float s=((l-a.x)*ey-(y-a.y)*ex)*inv,d=((y-a.y)*dx-(l-a.x)*dy)*inv;
     for(int x=l;x<r;x++,s+=k,d+=kk){
       if(s<0||d<0||s+d>1)continue;
       int p=y*SIDE+x;
       float high=a.q+(b.q-a.q)*s+(c.q-a.q)*d;
       if(high<=heights[p])continue;
       if(tex){
         int u=mn(tex[0]-1,mx(0,(a.u+(b.u-a.u)*s+(c.u-a.u)*d)*tex[0]));
         int v=mn(tex[1]-1,mx(0,(a.v+(b.v-a.v)*s+(c.v-a.v)*d)*tex[1]));
         if((tex[2+u+v*tex[0]]>>24)<110)continue;
       }
       heights[p]=high;
     }
   }
 }
}
static int frozen=-1,prevCount=-1;
static void sunmap(float* cmd,int length,int fixed,int revision){
 float ex=-(cam[12]*cam[0]+cam[13]*cam[1]+cam[14]*cam[2]);
 eyeY=-(cam[12]*cam[4]+cam[13]*cam[5]+cam[14]*cam[6]);
 float ez=-(cam[12]*cam[8]+cam[13]*cam[9]+cam[14]*cam[10]);
 float dx=(ex-SX*eyeY)*SCALE,dz=(ez-SZ*eyeY)*SCALE;
 // Centre the light on the visible street rather than the camera up in
 // the air. A stable world-aligned grid lets us reuse building/tree depth
 // while updating the moving cast at the full presented frame rate.
 float offset=mx(0,eyeY-plane), aim=SCALE*mn(offset>6?124.f:7.f,offset/mx(.15f,cam[6]));
 float focusX=dx+aim*(SX*cam[6]-cam[2]),focusZ=dz+aim*(SZ*cam[6]-cam[10]);
 if(frozen!=revision||prevCount!=fixed||
    __builtin_fabsf(focusX-baseX-SIDE*.5f)>SCALE*6||
    __builtin_fabsf(focusZ-baseZ-SIDE*.5f)>SCALE*6){
   baseX=__builtin_floorf(focusX)-SIDE/2;
   baseZ=__builtin_floorf(focusZ)-SIDE/2;
   frozen=revision;prevCount=fixed;
   for(int i=0;i<SIDE*SIDE;i++)heights[i]=-10000;
   for(int n=0;n<fixed;n++)if(cmd[n*24+11]>0)caster(cmd+n*24);
   for(int i=0;i<SIDE*SIDE;i++)fixedSun[i]=heights[i];
 }else{
   for(int i=0;i<SIDE*SIDE;i++)heights[i]=fixedSun[i];
 }
 for(int n=fixed;n<length;n++)if(cmd[n*24+11]>0)caster(cmd+n*24);
 originX=dx-baseX;originZ=dz-baseZ;
 ax=SCALE*(cam[0]-SX*cam[4])/S;ay=SCALE*(cam[1]-SX*cam[5])/S;az=-SCALE*(cam[2]-SX*cam[6]);
 bx=SCALE*(cam[8]-SZ*cam[4])/S;by=SCALE*(cam[9]-SZ*cam[5])/S;bz=-SCALE*(cam[10]-SZ*cam[6]);
 cx0=cam[4]/S;cy0=cam[5]/S;cz0=-cam[6];
 sunX=(SX*cam[0]+cam[4]+SZ*cam[8])*.768f;
 sunY=(SX*cam[1]+cam[5]+SZ*cam[9])*.768f;
 sunZ=-(SX*cam[2]+cam[6]+SZ*cam[10])*.768f;

}
static inline float sunShadow(float x,float z,float h){
 if(x<.01f||z<.01f||x>=SIDE-1||z>=SIDE-1)return 0;
 int i=(int)x+(int)z*SIDE;
 float u=x-(int)x,v=z-(int)z;
 float a=(heights[i]>h)*(1-u)+(heights[i+1]>h)*u;
 float b=(heights[i+SIDE]>h)*(1-u)+(heights[i+SIDE+1]>h)*u;
 return (a+(b-a)*v)*mn(1,mn(mn(x,z),mn(SIDE-x,SIDE-z))*.029f);
}
// Optional 2x resolve for small CPU viewports. No labels are composited in
// screen coordinates: the second pass reprojects real sign triangles through
// the same view matrix and tests the first pass depth, including moving objects.
static int finePass,inkPass;
static inline U halfRGB(U a,U b){return (a&b)+(((a^b)&0xfefefefeU)>>1);}
static inline U blendRGB(U a,U b,unsigned n){
 U rb=(((a&0xff00ff)*(256-n)+(b&0xff00ff)*n)>>8)&0xff00ff;
 U g=(((a&0xff00)*(256-n)+(b&0xff00)*n)>>8)&0xff00;
 return 0xff000000|g|rb;
}
static inline U printSample(U* image, int tw, int th,float u,float v){
 float x=mx(0,mn(tw-1.01f,u*tw-.5f)),y=mx(0,mn(th-1.01f,v*th-.5f));
 int i=(int)x,j=(int)y;
 U *p=image+i+j*tw;
 int a=(x-i)*256,b=(y-j)*256;
 return blendRGB(blendRGB(*p,p[1],a),blendRGB(p[tw],p[tw+1],a),b);
}
static void raster(P a,P b,P c,U tint,U *texture,float shade,int fx,float opacity,float fog){
 float dx=b.x-a.x,dy=b.y-a.y,ex=c.x-a.x,ey=c.y-a.y;
 float det=dx*ey-ex*dy;
 if((fx>0&&fx!=6)?__builtin_fabsf(det)<.15f:(mirror?det<=.48f:det>=-.15f))return;
 float l=mn(a.x,mn(b.x,c.x)),r=mx(a.x,mx(b.x,c.x));
 if(r<0||l>=W)return;
 if(a.y>b.y){P t=a;a=b;b=t;}
 if(b.y>c.y){P t=b;b=c;c=t;}
 if(a.y>b.y){P t=a;a=b;b=t;}
 if(c.y<=0||a.y>=H)return;
 int top=(int)mx(0,__builtin_ceilf(a.y-.5f)),bottom=(int)mn(H,__builtin_ceilf(c.y-.5f));
 if(top>=bottom)return;
 stats++;
 dx=b.x-a.x;dy=b.y-a.y;ex=c.x-a.x;ey=c.y-a.y;
 float scale=1/(dx*ey-ex*dy);
 #define GX(p) (((b.p-a.p)*ey-(c.p-a.p)*dy)*scale)
 #define GY(p) (((c.p-a.p)*dx-(b.p-a.p)*ex)*scale)
 float qx=GX(q),qy=GY(q),ux=GX(u),uy=GY(u),vx=GX(v),vy=GY(v);
 int tw=0,th=0;
 if(texture){
 tw=texture[0];th=texture[1];texture+=2;
 float ratio=__builtin_fabsf((b.u/b.q-a.u/a.q)*(c.v/c.q-a.v/a.q)-(c.u/c.q-a.u/a.q)*(b.v/b.q-a.v/a.q))*tw*th/__builtin_fabsf(det);
 while(ratio>3.6f&&tw>32&&th>32){texture+=tw*th;tw>>=1;th>>=1;ratio*=.25f;}
 }
 float farSlope=ex/ey,upSlope=dy?dx/dy:0,downSlope=c.y==b.y?0:(c.x-b.x)/(c.y-b.y);
 int R=red(tint),G=green(tint),F=blue(tint);
 int sr=(int)(shade*256),ag=(int)((1-fog)*(midday?223:19)),ab=(int)((1-fog)*(midday?239:44)),ar=(int)((1-fog)*(midday?202:14));
 U flat=rgb(R*sr/256+ar,G*sr/256+ag,F*sr/256+ab);
 for(int j=top;j<bottom;j++){
 float y=j+.5f,yp=y-a.y,one=a.x+yp*farSlope,two=y<b.y?a.x+yp*upSlope:b.x+(y-b.y)*downSlope;
 int lo=(int)mx(0,__builtin_ceilf(mn(one,two)-.5f)),hi=(int)mn(W,__builtin_ceilf(mx(one,two)-.5f));
 if(lo>=hi)continue;
 float xp=lo+.5f-a.x,q=a.q+xp*qx+yp*qy,u=a.u+xp*ux+yp*uy,v=a.v+xp*vx+yp*vy;
 int end=j*W+hi,pos=j*W+lo;
 if(finePass){
 // Inverse depth is affine within a projected triangle. Evaluate the equation
 // at the *parent* sample center before comparing; this also handles oblique
 // views with a steep perspective gradient. Never paint through trees/poles.
 int base=(j>>1)*(W>>1);
 float py=-(float)(j&1);
 for(;pos<end;pos++,q+=qx,u+=ux,v+=vx){
   int i=pos-j*W;
   float coarse=q+(-(float)(i&1))*qx+py*qy;
   float actual=D[base+(i>>1)];
   if(q<=0||actual<=0||__builtin_fabsf(actual-coarse)>.00027f*actual)continue;
   float inv=1/q;
   U col=printSample(texture,tw,th,u*inv,v*inv);
   out[pos]=rgb(red(col)*fog+ar,green(col)*fog+ag,blue(col)*fog+ab);
 }
 }else if(fx==6&&texture){
 // Late glass pass: read the final colour only where a near shop is visible.
 // Retain depth for the sign resolve. No depth write, secondary view or blur.
 for(;pos<end;pos++,q+=qx,u+=ux,v+=vx){
   if(q<=D[pos])continue;
   float inv=1/q;
   int x=mn(tw-1,mx(0,u*inv*tw)),row=mn(th-1,mx(0,v*inv*th));
   U col=texture[row*tw+x];
   out[pos]=blendRGB(out[pos],col,(U)((col>>24)*opacity));
 }
 }else if(fx>0){
 for(;pos<end;pos++,q+=qx,u+=ux,v+=vx){
 if(q<D[pos]*.9995f)continue;
 float inv=2/q, xx=u*inv-1,yy=v*inv-1;
 float power;
 if(fx==2){float t=(yy+1)*.5f;power=(1-__builtin_fabsf(xx)/(.1f+.9f*t))*(1-t)*.75f;}
 else {float d=(xx*xx+yy*yy)*512;if(d>=512)continue;power=radial[(int)d];if(fx==5){U n=pos*0x9e3779b1;n^=n>>13;power*=.1f+(n&127)*.0065f;}}
 if(power<=.005f)continue;
 U old=out[pos];float k=power*opacity;
 if(fx==3){k=1-k;out[pos]=rgb(red(old)*k,green(old)*k,blue(old)*k);}
 else out[pos]=rgb(red(old)+R*k,green(old)+G*k,blue(old)+F*k);
 }
 }else if(inkPass){
 // The fast mode and far plaques use the identical geometry, with a
 // bilinear tap for subpixel strokes even when the 2x pass is switched off.
 for(;pos<end;pos++,q+=qx,u+=ux,v+=vx){
   if(q<=D[pos])continue;
   D[pos]=q;
   float inv=1/q;
   U col=printSample(texture,tw,th,u*inv,v*inv);
   out[pos]=rgb(red(col)*fog+ar,green(col)*fog+ag,blue(col)*fog+ab);
 }
 }else if(texture&&midday){
 // Project only visible fragments. Shadows on the road use the same DEM
 // geometry as the board; there is no night mirror or glare in sunlight.
 float xx=lo+.5f-HX,yy=HY-y;
 float sx=ax*xx+ay*yy+az,sz=bx*xx+by*yy+bz,sy=cx0*xx+cy0*yy+cz0;
 for(;pos<end;pos++,q+=qx,u+=ux,v+=vx,sx+=ax,sz+=bx,sy+=cx0){
   if(q<=D[pos])continue;
   float inv=1/q;
   int x=mn(tw-1,mx(0,u*inv*tw)),row=mn(th-1,mx(0,v*inv*th));
   U col=texture[row*tw+x];
   if(!fx&&(col>>24)<110)continue;
   D[pos]=q;
   float occlusion=(fx<0&&inv<156)?sunShadow(originX+sx*inv,originZ+sz*inv,eyeY+sy*inv+.15f):0;
   // Warm sun, cool skylight in the shade.
   out[pos]=rgb(red(col)*shade*(1.035f-.43f*occlusion)+ar,
                green(col)*shade*(1.0f-.34f*occlusion)+ag,
                blue(col)*shade*(.95f-.19f*occlusion)+ab);
 }
 }else if(texture){
 for(;pos<end;pos++,q+=qx,u+=ux,v+=vx){
 if(q<=D[pos])continue;
 float inv=1/q;
 int x=(int)(u*inv*tw),y=(int)(v*inv*th);
 if((U)x>=(U)tw)x=x<0?0:tw-1;
 if((U)y>=(U)th)y=y<0?0:th-1;
 U col=texture[y*tw+x];
 if(!fx&&(col>>24)<110)continue;
 D[pos]=q;
 int rr=red(col),gg=green(col),bb=blue(col);
 if(fx<0){
 // Reflect only through wet surfaces. The disturbance is anchored to their UVs,
 // not to the screen: vertical blur is stronger on the rougher asphalt.
 unsigned n=(y*tw+x)*0xa8f3b6cdU; n^=n>>13;
 int rough=col>>24;
 int px=((pos-j*W)>>2)+(((int)(n&7)-3)>>2);
 int py=(j>>2)+(((int)((n>>10)&255)-128)*(rough+40)>>14);
 px=px<0?0:px>=rw?rw-1:px;py=py<0?0:py>=rh?rh-1:py;
 U shine=sky[py*rw+px];
 int gain=fx==-3?78:fx==-2?59:208-(rough*7>>4);
 // Preserve warm or cool light, retain a darker base in the puddles.
 int base=fx==-3?192:fx==-2?162:182;
 out[pos]=rgb((rr*base+red(shine)*gain)/256+ar,(gg*base+green(shine)*gain)/256+ag,(bb*base+blue(shine)*gain)/256+ab);
 }else {int k=(rr+gg+bb>364)?(int)(fog*274):sr;out[pos]=rgb((rr*k>>8)+ar,(gg*k>>8)+ag,(bb*k>>8)+ab);}
 }
 }else{
 for(;pos<end;pos++,q+=qx)if(q>D[pos]){D[pos]=q;out[pos]=flat;}
 }
 }
}
static V vv[192];static P pp[192];
static float viewX,viewZ;
static void mesh(float *cmd){
 int fx=(int)cmd[3];
 inkPass=cmd[11]<0;
 float *m=cmd+8;
 float x=m[12],y=m[13],z=m[14];
 if(cmd[15]==1&&((viewX-x)*m[8]+(viewZ-z)*m[10])<-.04f)return;
 float cz=-(x*cam[2]+y*cam[6]+z*cam[10]+cam[14]);
 const float rad=cmd[5];
 if(cz+rad<NEAR||cz>cmd[7]||cz*cmd[6]>S)return;
 if(mirror&&(cz>61||y<plane+.18f||(rad<.75f&&cmd[4]<.4f)||(rad<2.7f&&cz>23&&!cmd[4])))return;
 float cx=x*cam[0]+y*cam[4]+z*cam[8]+cam[12],cy=x*cam[1]+y*cam[5]+z*cam[9]+cam[13];
 if(__builtin_fabsf(cx)*S>HX*cz+rad*(HX+S)||__builtin_fabsf(cy)*S>HY*cz+rad*(HY+S))return;
 float a[9];
 for(int i=0;i<3;i++){
 int k=i*4;
 a[i*3]=m[k]*cam[0]+m[k+1]*cam[4]+m[k+2]*cam[8];
 a[i*3+1]=m[k]*cam[1]+m[k+1]*cam[5]+m[k+2]*cam[9];
 a[i*3+2]=-m[k]*cam[2]-m[k+1]*cam[6]-m[k+2]*cam[10];
 }
 U *g=(U*)(U)((cmd[4]<0&&(mirror||cz>30.f))?-cmd[4]:cmd[0]),*tex=(U*)(U)cmd[1];U tint=*((U*)(cmd+2));
 int count=g[0],n=g[1];float *buf=(float*)(g+2);
 for(int i=0;i<count;i++){
 float u=buf[0],v=buf[1],w=buf[2];
 V p={cx+u*a[0]+v*a[3]+w*a[6],cy+u*a[1]+v*a[4]+w*a[7],cz+u*a[2]+v*a[5]+w*a[8],buf[3],buf[4]};buf+=5;
 vv[i]=p;if(p.z>=NEAR)pp[i]=project(p);
 }
 float dist=mx(0,cz-10),fog=1/(1+(midday?.000104f:.000165f)*dist*dist),lit=mx(0,cmd[4]);
 U *faces=(U*)buf;
 for(int i=0;i<n;i++,faces+=4){
 int aa=faces[0],bb=faces[1],cc=faces[2];
 V v0=vv[aa],v1=vv[bb],v2=vv[cc];
 if(v0.z<NEAR&&v1.z<NEAR&&v2.z<NEAR)continue;
 float light=lit>0?1+mn(lit*.12f,.33f):((float*)faces)[3];
 if(cmd[11]<0){light=1.f;}
 else if(midday&&!lit){
   // Camera-space cross product includes scale, rotation and terrain tilt;
   // the z sign is reversed in this renderer's forward coordinate frame.
   float a=v1.x-v0.x,b=v1.y-v0.y,c=v1.z-v0.z,d=v2.x-v0.x,e=v2.y-v0.y,f=v2.z-v0.z;
   float nx=c*e-b*f,ny=a*f-c*d,nz=b*d-a*e;
   float incidence=(sunX*nx+sunY*ny+sunZ*nz)/__builtin_sqrtf(nx*nx+ny*ny+nz*nz+.000000001f);
   light=fx<0?1.054f: .81f+.55f*mx(0,incidence);
 }else if(tex)light=.33f+light*.78f;
 float shade=fog*light,opacity=fog*lit;
 if(v0.z>=NEAR&&v1.z>=NEAR&&v2.z>=NEAR)raster(pp[aa],pp[bb],pp[cc],tint,tex,shade,fx,opacity,fog);
 else{
 V p[3]={v0,v1,v2};P clip[5];int k=0;
 for(int j=0;j<3;j++){
 V f=p[j],h=p[j==2?0:j+1];
 if(f.z>=NEAR)clip[k++]=project(f);
 if((f.z>=NEAR)!=(h.z>=NEAR))clip[k++]=project(cut(f,h));
 }
 for(int j=2;j<k;j++)raster(clip[0],clip[j-1],clip[j],tint,tex,shade,fx,opacity,fog);
 }
 }
}
// Quarter-resolution separable phosphor glow. No full-size HDR buffers.
static void bloom(U *buf){
 int w=W>>2,h=H>>2;
 U *tmp=buf+w*h;
 for(int y=0;y<h;y++)for(int x=0;x<w;x++){
 int r=0,g=0,b=0;
 for(int j=0;j<4;j++){
 U t=out[W*(4*y+j)+4*x+((j*3+1)&3)];
 if((red(t)+green(t)+blue(t))>462){r+=red(t);g+=green(t);b+=blue(t);}
 }
 buf[y*w+x]=rgb(r>>2,g>>2,b>>2);
 }
 // Sliding separable kernel: 2 taps per sample and no wrapping at row edges.
 for(int pass=0;pass<2;pass++){
 int count=pass?w:h,len=pass?h:w,st=pass?w:1;
 for(int line=0;line<count;line++){
  int start=pass?line:line*w;
  int r=0,g=0,b=0;
  for(int j=-4;j<len;j++){
   if(j+4<len){U c=buf[start+(j+4)*st];r+=red(c);g+=green(c);b+=blue(c);}
   if(j>=5){U c=buf[start+(j-5)*st];r-=red(c);g-=green(c);b-=blue(c);}
   if(j>=0)tmp[start+j*st]=rgb(r/9,g/9,b/9);
  }
 }
 U *p=tmp;tmp=buf;buf=p;
 }
 for(int y=0;y<h;y++)for(int x=0;x<w;x++){
 U c=buf[y*w+x];if((c&0xffffff)==0)continue;
 int r=red(c)*5/10,g=green(c)*5/10,b=blue(c)*5/10;
 for(int j=0;j<4;j++)for(int k=0;k<4;k++){
 int pos=(y*4+j)*W+x*4+k;U old=out[pos];out[pos]=rgb(red(old)+r,green(old)+g,blue(old)+b);
 }
 }
}
int draw(U *pixels,int w,int h,float focal,float *camera,float *cmd,int length,int rich,int planeMM,int day,int fixed,int revision){
 midday=day;
 plane=.001f*planeMM;
 out=pixels;D=(float*)(out+w*h);W=w;H=h;S=focal;HX=w*.5f;HY=h*.5f;cam=camera;stats=0;
 if(midday)sunmap(cmd,length,fixed<0||fixed>length?0:fixed,revision);
 for(int j=0;j<h;j++){
 float t=mn(1,(float)j/(H*.52f));
 U color=rgb(7+22*t,10+22*t,26+41*t);
 if(midday){
   float altitude=mx(0,((HY-j)*cam[5]/focal-cam[6]));
   float fade=1/(1+3.8f*altitude);
   color=rgb(56+168*fade,132+105*fade,222+28*fade);
   if(sunZ>.01f){
     float dx=HX+S*sunX/sunZ,dy=HY-S*sunY/sunZ-j;
     float r=S*.35f, inv=1/(S*S);
     if(__builtin_fabsf(dy)<r&&dx>-r&&dx<W+r){
       for(int x=0;x<w;x++){
         float q=((x-dx)*(x-dx)+dy*dy)*inv;
         float glint=mx(0,1/(1+q*123)-.062f)+(q<.00077f);
         out[j*w+x]=rgb(red(color)+163*glint,green(color)+123*glint,blue(color)+69*glint);
         D[j*w+x]=0;
       }
       continue;
     }
   }
 }
 for(int x=0;x<w;x++){int i=j*w+x;out[i]=color;D[i]=0;}
 }
 // Gather the very small set of late surfaces separately. Close occluders
 // and the paving render before the asphalt, so we only pay for visible wet pixels.
 int nwet=0,nfx=0,nproxy=0;
 if(!radial[0])for(int i=0;i<512;i++){float d=1-__builtin_sqrtf(i*(1.f/512));radial[i]=d*d;}

 mirror=0;
 viewX=-(cam[12]*cam[0]+cam[13]*cam[1]+cam[14]*cam[2]);
 viewZ=-(cam[12]*cam[8]+cam[13]*cam[9]+cam[14]*cam[10]);
 for(int n=0;n<length;n++){
 float* p=cmd+n*24;
 if(p[3]<0&&nwet<4096)wet[nwet++]=n;
 else if(p[3]>0&&nfx<4096)glowfx[nfx++]=n;
 else {
 if(!midday&&(p[5]>.72f||p[4]>.3f))proxy[nproxy++]=n;
 mesh(p);
 }
 }
  if(midday){for(int n=nwet-1;n>=0;n--)mesh(cmd+wet[n]*24);}
  else if(nwet){
 int primary=stats;
 rw=w>>2;rh=h>>2;
 sky=pixels+2*w*h;out=sky;D=(float*)(out+rw*rh);
 W=rw;H=rh;S=focal*.25f;HX=W*.5f;HY=H*.5f;
 float flip[16];
 for(int i=0;i<16;i++)flip[i]=camera[i];
 for(int i=0;i<3;i++){flip[12+i]+=2*plane*flip[4+i];flip[4+i]=-flip[4+i];}
 cam=flip;mirror=1;
 for(int i=0;i<rw*rh;i++){out[i]=0xff321a12;D[i]=0;}
 for(int n=0;n<nproxy;n++)mesh(cmd+proxy[n]*24);
 stats=primary;mirror=0;
 out=pixels;D=(float*)(out+w*h);W=w;H=h;S=focal;HX=w*.5f;HY=h*.5f;cam=camera;
 for(int n=nwet-1;n>=0;n--)mesh(cmd+wet[n]*24);
 }
 for(int n=0;n<nfx;n++)mesh(cmd+glowfx[n]*24);
 if(rich&&!midday)bloom(out+w*h*2);
 return stats;
}




// Separable, packed RGBA upsample of the existing world. Only actual visible
// signage is shaded at twice the linear resolution, never a second city draw.
void detail(U* pixels,float* cmd,int fixed,int length){
 int w=W,h=H;
 out=pixels+w*h*2;
 // Two packed writes for the four pixels, with the next source pixel
 // carried by the loop. No extra framebuffer or readback.
 typedef unsigned long long Wide;
 for(int y=0;y<h;y++){
   U* p=pixels+y*w;
   Wide* dst=(Wide*)(out+4*w*y);
   U* next=(y+1==h)?p:p+w;
   U a=p[0],da=next[0];
   for(int x=0;x<w-1;x++){
     U b=p[x+1],db=next[x+1],ab=halfRGB(a,b);
     dst[x]=(Wide)a|((Wide)ab<<32);
     dst[x+w]=(Wide)halfRGB(a,da)|((Wide)halfRGB(ab,halfRGB(da,db))<<32);
     a=b;da=db;
   }
   U end=halfRGB(a,da);
   dst[w-1]=(Wide)a|((Wide)a<<32);
   dst[w+w-1]=(Wide)end|((Wide)end<<32);
 }
 // align the base pixel center with its unfiltered sample (top-left)
 W*=2;H*=2;S*=2;HX=HX*2-.5f;HY=HY*2-.5f;
 finePass=1;
 int primary=stats;
 for(int i=fixed;i<length;i++) if(cmd[24*i+11]<0)mesh(cmd+24*i);
 stats=primary;
 finePass=0;
 W=w;H=h;S*=.5f;HX=w*.5f;HY=h*.5f;out=pixels;
}
