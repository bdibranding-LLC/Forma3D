// Subpixel curve rasterization against fixed orthographic Cycles color/depth plates.
// MSVC x64, cl /O2 /fp:fast /arch:AVX2 /LD /std:c++17 /EHsc portrait_strands.cpp
#include <algorithm>
#include <cmath>
#include <cstdint>
#include <cstring>
#include <vector>

namespace {
constexpr int B=1536, W=768, S=W*W;
struct Head {uint32_t magic,guides,points; float lo[3],quant[3];};
struct Vec {float x,y,z;};
struct Pix {float z, weight, alpha, r,g,b;};
struct Vtx {float x,y,z,r;};
inline float sat(float v){return std::max(0.f,std::min(v,1.f));}
inline float sq(float v){return v*v;}
inline float lut(int v){return 255.f*std::sqrt(float(v)/212.f);}
inline void draw(Pix& p,float depth,float amount,const Vec& rgb){
    if(amount<=0 || depth>p.z+.016f) return;
    float w=amount;
    if(depth < p.z) {
        float f=std::max(0.f,1.f-(p.z-depth)*124.f);
        p.weight*=f;p.r*=f;p.g*=f;p.b*=f;
        p.z=depth;
    } else w *= std::max(0.f,1.f-(depth-p.z)*124.f);
    p.alpha += amount;
    p.weight+=w;p.r+=w*rgb.x;p.g+=w*rgb.y;p.b+=w*rgb.z;
}
}
extern "C" __declspec(dllexport) int render_view(const unsigned char* raw,int bytes,const float* mat,
    const unsigned char* color,const float* depth,unsigned char* output,int stride,float bias,float gain){
    if (bytes<36) return -1;
    const auto& h=*reinterpret_cast<const Head*>(raw);
    if (h.magic!=0x32524846 || 36LL+4LL*h.guides+7LL*h.points!=bytes) return -2;
    auto* desc=raw+36;
    auto* xyz=reinterpret_cast<const uint16_t*>(desc+4*h.guides);
    auto* rad=reinterpret_cast<const uint8_t*>(xyz+3*h.points);
    float x0=0,y0=0;
    float high=h.lo[1]+65535*h.quant[1],low=h.lo[1];
    float crop=std::min(.48f,.364f+std::max(0.f,high-1.785f)*1.45f+std::min(.078f,std::max(0.f,1.475f-low)*.76f));
    float scale=W/crop;
    float step=3200/scale;
    float startx=(B-step*W)*.5f;
    float starty=std::max(0.f,std::min(B-step*W,(1.588f-std::max(1.795f,high+.022f))*3200+B*.5f));
    std::vector<Pix> pix(S);
    std::vector<float> z(S);
    for(int y=0;y<W;y++){
        int yy=int(starty+(y+.5f)*step);
        for(int x=0;x<W;x++){
            int xx=int(startx+(x+.5f)*step);
            float d=depth[yy*B+xx];
            z[y*W+x]=d+bias;
            pix[y*W+x].z=d+bias;
        }
    }
    float t[12];
    for (int i=0;i<3;i++){
        const float inv=i==2?1.f:1.f/step;
        t[4*i+3]=(mat[4*i+3]-(i==0?startx:(i==1?starty:0)))*inv-(i==2?0:.5f);
        for(int j=0;j<3;j++){
            t[4*i+3]+=mat[4*i+j]*h.lo[j]*inv;
            t[4*i+j]=mat[4*i+j]*h.quant[j]*inv;
        }
    }
    auto point=[&](int i){
        float a=xyz[i*3],b=xyz[i*3+1],c=xyz[i*3+2];
        return Vtx{t[0]*a+t[1]*b+t[2]*c+t[3],t[4]*a+t[5]*b+t[6]*c+t[7],
              t[8]*a+t[9]*b+t[10]*c+t[11],rad[i]*scale*.000002f*gain};
    };
    int index=0;
    int segments=0;
    constexpr int D=128; std::vector<float> roots(D*D);
    for (int g=0;g<h.guides;g++){
        int n=desc[g*4];
        if(n<2||index+n>h.points)return -3;
        const Vec pigment{lut(desc[g*4+1]),lut(desc[g*4+2]),lut(desc[g*4+3])};
        Vtx p=point(index++);
        int rx=int(p.x+.5f),ry=int(p.y+.5f);
        if((unsigned)rx<W&&(unsigned)ry<W&&std::abs(z[ry*W+rx]-p.z)<.005f){
            roots[(ry/6)*D+rx/6]+=1.f;
        }
        for(int j=1;j<n;j++){
            const Vtx q=point(index++);
            const Vtx a=p;p=q;
            float dx=q.x-a.x,dy=q.y-a.y,dz=q.z-a.z;
            float cx=.5f*(a.x+q.x),cy=.5f*(a.y+q.y),cz=.5f*(a.z+q.z);
            float extent=std::max(std::abs(dx),std::abs(dy));
            if(extent<.00005f || cx< -extent*.5f-1|| cy< -extent*.5f-1||cx>W+extent*.5f+1||cy>W+extent*.5f+1)continue;
            if(cx>1&&cx<W-2&&cy>1&&cy<W-2&&cz - z[int(cy)*W+int(cx)] > .011f+extent/scale*1.5f+std::abs(dz)*.5f) continue;
            const float len=std::sqrt(dx*dx+dy*dy);
            const float u=(cx-.5f*W)/(.098f*scale);
            const float v=(cy-(B*.5f-starty-187.f)/step)/(.112f*scale);
            const float front=sat((1.65f-cz)*8.f);
            const float angle=(dx*.40f+dy*.75f+dz*scale*.46f)/std::sqrt(len*len+dz*dz*scale*scale+.000001f);
            const float spec=sq(sq(sq(sat(1.f-angle*angle))));
            float bright=.50f+.32f*sat(.72f-.25f*u-.55f*v)+.20f*front+.17f*sat(std::abs(u)-.65f);
            float rim=22.f*sat((u-.37f)*1.5f)*sat((.90f-v)*1.18f);
            float sheen=spec*(7.f+14.f*sat(.30f-.42f*v-.33f*u))+rim;
            bright*=.68f+.32f*sat((j-.5f)*6.f/(n-1));
            const Vec rgb{pigment.x*bright+sheen,pigment.y*bright+sheen*.92f,pigment.z*bright+sheen*.84f};
            int steps=std::max(1,int(std::ceil(extent)));
            const float inc=1.f/steps;
            float alpha=len*inc;
            for(int r=0;r<steps;r++){
                float f=(r+.5f)*inc;
                float xx=a.x+dx*f,yy=a.y+dy*f,zz=a.z+dz*f;
                float coverage=alpha*(a.r+(q.r-a.r)*f);
                if(xx<0||yy<0||xx>=W-1||yy>=W-1)continue;
                int x=int(xx), y=int(yy), ii=y*W+x;
                float fx=xx-x,fy=yy-y;
                if(zz<z[ii])draw(pix[ii],zz,coverage*(1-fx)*(1-fy),rgb);
                if(zz<z[ii+1])draw(pix[ii+1],zz,coverage*fx*(1-fy),rgb);
                if(zz<z[ii+W])draw(pix[ii+W],zz,coverage*(1-fx)*fy,rgb);
                if(zz<z[ii+W+1])draw(pix[ii+W+1],zz,coverage*fx*fy,rgb);
            }
            segments++;
        }
    }
    if (index!=h.points)return -4;
    // Place a soft pigment layer only at the projected scalp roots of this style.
    std::vector<float> buf(D*D);
    for(int pass=0;pass<3;pass++){
        for(int j=1;j<D-1;j++)for(int i=1;i<D-1;i++){
            int k=i+D*j;
            buf[k]=.25f*(roots[k-1]+2*roots[k]+roots[k+1]);
        }
        for(int j=1;j<D-1;j++)for(int i=1;i<D-1;i++){
            int k=i+D*j;
            roots[k]=.25f*(buf[k-D]+2*buf[k]+buf[k+D]);
        }
    }
    auto blend=[&](int x,int y){
        int yy=int(starty+(y+.5f)*step),xx=int(startx+(x+.5f)*step);
        int k=y*W+x;auto& p=pix[k];
        const auto* base=color+3*(yy*B+xx);
        float X=(x+.5f)/6.f-.5f,Y=(y+.5f)/6.f-.5f;
        int I=std::clamp(int(X),0,D-2),J=std::clamp(int(Y),0,D-2),ii=I+D*J;
        float a=X-I,b=Y-J;
        float mask=(1-b)*((1-a)*roots[ii]+a*roots[ii+1])+b*((1-a)*roots[ii+D]+a*roots[ii+D+1]);
        float shade=z[k]<1.84f ? std::min(.79f,1.f-std::exp(-std::max(0.f,mask)*.24f)):0.f;
        float opacity=p.weight>0?1.f-std::exp(-1.09f*p.alpha):0;
        float factor=opacity/std::max(.000001f,p.weight);
        return Vec{
            (base[0]*(1-shade)+45*shade)*(1-opacity)+p.r*factor,
            (base[1]*(1-shade)+29*shade)*(1-opacity)+p.g*factor,
            (base[2]*(1-shade)+20*shade)*(1-opacity)+p.b*factor};
    };
    for (int y=0;y<W;y+=2){
        for(int x=0;x<W;x+=2){
            float r=0,g=0,b=0;
            for(int j=0;j<2;j++)for(int i=0;i<2;i++){
                auto sample=blend(x+i,y+j);r+=sample.x;g+=sample.y;b+=sample.z;
            }
            auto* dest=output+stride*(y/2)+3*(x/2);
            dest[0]=uint8_t(std::min(255.f,r*.25f+.5f));dest[1]=uint8_t(std::min(255.f,g*.25f+.5f));dest[2]=uint8_t(std::min(255.f,b*.25f+.5f));
        }
    }
    return segments;
}
