// x64 Developer Command Prompt, run from the Forma directory:
// mkdir .temp\native
// cl /nologo /O2 /EHsc /std:c++17 /LD /Fo.temp\native\ear_segments.obj /Fe.temp\native\ear_segments_v2.dll tools\ear_segments.cpp
#include "strand_contact.cpp"
#include <array>
#include <limits>
namespace {
using M = std::array<double,12>; // 3 x 4, row-major
using Row = std::array<double,8>;
using Coeff = std::array<Row,3>;
using V3 = std::array<double,3>;
struct Block {
    Coeff center, extent;
    int start, end, right=-1, earliest;
};
struct Face { Box box; int a,b,c; Triangle tri; };
struct End {
    Row x, abs;
    double radius;
    End(const Point& p, double r, double w, double dx, V3 origin):radius(r) {
        for(int i=0;i<3;++i) {
            x[i]=p.v[i]-origin[i];
            x[i+4]=x[i]*w;
        }
        x[0]+=dx; x[3]=1; x[7]=w;
        for(int i=0;i<8;i++) abs[i]=std::abs(x[i]);
    }
};
inline double dot8(const Row& a,const Row& b) {
    return ((a[0]*b[0]+a[1]*b[1])+(a[2]*b[2]+a[3]*b[3]))+
           ((a[4]*b[4]+a[5]*b[5])+(a[6]*b[6]+a[7]*b[7]));
}
inline Point map3(const M& m,const Point& v) {
    Point out;
    for(int i=0;i<3;i++){
        auto t=m.data()+4*i;
        out.v[i]=float(t[0]*v.v[0]+t[1]*v.v[1]+t[2]*v.v[2]+t[3]);
    }
    return out;
}
inline double dot4(const double* m,const double* v){
    return m[0]*v[0]+m[1]*v[1]+m[2]*v[2]+m[3]*v[3];
}
struct Motion {
    V3 origin;
    std::vector<M> toSkull, delta;
    std::vector<Coeff> maps;
    std::vector<int> order;
    std::vector<Block> blocks;
    std::vector<Point> verts;
    std::vector<Face> faces;
    std::vector<Node> nodes;
    double scale=1;
    Motion(int n,const M* d,const M* ear,const M* inverse,const Point* p,int nv,const int* tri,int nt)
      :origin{0.,0.,1.60},delta(d,d+n),maps(n),order(n) {
        if(ear) {
            toSkull.assign(ear,ear+n);
            for(int j=0;j<3;j++)origin[j]=ear[0][4*j+3];
            verts.assign(p,p+nv);
            faces.reserve(nt);
            for(int i=0;i<nt;i++,tri+=3) {
                const int a=tri[0], b=tri[1], c=tri[2];
                faces.push_back({Box::triangle(p[a],p[b],p[c]),a,b,c,Triangle(p[a],p[b],p[c])});
            }
            nodes.reserve(nt/2+1);
            buildMesh(0,nt);
        }
        const M eye{1,0,0,0,0,1,0,0,0,0,1,0};
        for(int f=0;f<n;f++) {
            const auto& inv=inverse?inverse[f]:eye;
            auto& m=maps[f];
            for(int i=0;i<3;i++) {
                const double* r=inv.data()+4*i;
                // Bound the largest singular value of the inverse by ||R R^T||_inf.
                double sum=0;
                for(int j=0;j<3;j++) {
                    const double* s=inv.data()+4*j;
                    sum+=std::abs(r[0]*s[0]+r[1]*s[1]+r[2]*s[2]);
                }
                scale=std::max(scale,std::sqrt(sum));
                for(int j=0;j<4;j++){
                    m[i][j]=r[j];
                    m[i][4+j]=r[0]*d[f][j]+r[1]*d[f][4+j]+r[2]*d[f][8+j];
                }
                for(int j=0;j<3;j++) {
                    m[i][3]+=m[i][j]*origin[j];
                    m[i][7]+=m[i][4+j]*origin[j];
                }
            }
        }
        std::iota(order.begin(),order.end(),0);
        blocks.reserve(n/2+1);
        buildMotion(0,n);
    }
    int buildMesh(int l,int h) {
        Box b=faces[l].box;
        for(int i=l+1;i<h;i++)b.extend(faces[i].box);
        int id=int(nodes.size());
        nodes.push_back({b,l,h,-1});
        if(h-l>6){
            int k=0;
            for(int i=1;i<3;i++)if(b.hi[i]-b.lo[i]>b.hi[k]-b.lo[k])k=i;
            int mid=(l+h)/2;
            std::nth_element(faces.begin()+l,faces.begin()+mid,faces.begin()+h,
                [k](const Face& a,const Face& b){return a.box.lo[k]+a.box.hi[k]<b.box.lo[k]+b.box.hi[k];});
            buildMesh(l,mid);
            nodes[id].right=buildMesh(mid,h);
        }
        return id;
    }
    int buildMotion(int l,int h) {
        auto mn=maps[order[l]], mx=mn;
        int earliest=order[l];
        for(int f=l+1;f<h;f++) {
            earliest=std::min(earliest,order[f]);
            const auto& a=maps[order[f]];
            for(int i=0;i<3;i++)for(int j=0;j<8;j++){
                mn[i][j]=std::min(mn[i][j],a[i][j]);
                mx[i][j]=std::max(mx[i][j],a[i][j]);
            }
        }
        const int id=int(blocks.size());
        blocks.push_back({{}, {},l,h,-1,earliest});
        int row=0,col=0; double best=-1;
        for(int i=0;i<3;i++)for(int j=0;j<8;j++){
            const double r=(mx[i][j]-mn[i][j])*.5;
            blocks[id].center[i][j]=(mx[i][j]+mn[i][j])*.5;
            blocks[id].extent[i][j]=r;
            const double w=r*(j%4==3?1.:(j<4?.03:.11))*(j<4?1.:.15);
            if(w>best){best=w;row=i;col=j;}
        }
        if(h-l>8) {
            int mid=(l+h)/2;
            std::nth_element(order.begin()+l,order.begin()+mid,order.begin()+h,
                [&](int a,int b){return maps[a][row][col]<maps[b][row][col];});
            buildMotion(l,mid);
            blocks[id].right=buildMotion(mid,h);
        } else std::sort(order.begin()+l,order.begin()+h);
        return id;
    }
    Point posed(const End& p,int f) const {
        Point v;
        const double c=p.x[7];
        const double w[4]={p.x[4]+origin[0]*c,p.x[5]+origin[1]*c,p.x[6]+origin[2]*c,c};
        for(int j=0;j<3;j++)v.v[j]=float(p.x[j]+origin[j]+dot4(delta[f].data()+4*j,w));
        return v;
    }
    bool mesh(int id,const Box& b,Vec a,Vec c,double r,double s,int f,const End& p,const End& q) const {
        const Node& node=nodes[id];
        if(node.right>=0){
            return (nodes[id+1].box.touches(b)&&mesh(id+1,b,a,c,r,s,f,p,q)) ||
                   (nodes[node.right].box.touches(b)&&mesh(node.right,b,a,c,r,s,f,p,q));
        }
        for(int j=node.start;j<node.end;j++){
            const auto& face=faces[j];
            if(!face.box.touches(b)||!face.tri.contact(a,c,r,s))continue;
            if(f<0)return true;
            const auto& m=toSkull[f];
            const Triangle actual(map3(m,verts[face.a]),map3(m,verts[face.b]),map3(m,verts[face.c]));
            if(actual.contact(Vec(posed(p,f)),Vec(posed(q,f)),p.radius,q.radius))return true;
        }
        return false;
    }
    // Interval arithmetic on the affine coefficients covers every frame in
    // the block. A contact is only emitted after an exact per-frame test.
    template<bool region, bool single>
    bool candidate(const End& p,const End& q,const Box& target,const Coeff& m,const Coeff* width,int f) const {
        V3 a,c; double ra=0,rb=0;
        const double r=p.radius*scale+5.e-7,s=q.radius*scale+5.e-7;
        for(int j=2;j>=0;j--) {
            a[j]=dot8(m[j],p.x);
            c[j]=dot8(m[j],q.x);
            const double u=single?0.:dot8((*width)[j],p.abs);
            const double v=single?0.:dot8((*width)[j],q.abs);
            if((a[j]+u+r<target.lo[j] && c[j]+v+s<target.lo[j]) ||
               (a[j]-u-r>target.hi[j] && c[j]-v-s>target.hi[j]))return false;
            ra+=u*u;rb+=v*v;
        }
        if(region)return true;
        if(!single && std::max(ra,rb)>4.e-6)return true;
        const double x=r+std::sqrt(ra), y=s+std::sqrt(rb);
        Box b;
        for(int j=0;j<3;++j) {
            b.lo[j]=float(std::min(a[j]-x,c[j]-y));
            b.hi[j]=float(std::max(a[j]+x,c[j]+y));
        }
        return mesh(0,b,Vec(a[0],a[1],a[2]),Vec(c[0],c[1],c[2]),x,y,f,p,q);
    }
    template<bool region>
    void visit(int id,const End& p,const End& q,const Box& target,int& first) const {
        const auto& node=blocks[id];
        if(node.earliest>=first||!candidate<region,false>(p,q,target,node.center,&node.extent,-1))return;
        if(node.right>=0) {
            int a=id+1,b=node.right;
            if(blocks[b].earliest<blocks[a].earliest)std::swap(a,b);
            visit<region>(a,p,q,target,first);
            if(region && first<int(order.size()))return;
            visit<region>(b,p,q,target,first);
        } else {
            for(int i=node.start;i<node.end && order[i]<first;i++) {
                int f=order[i];
                if(candidate<region,true>(p,q,target,maps[f],nullptr,f)){first=f;break;}
            }
        }
    }
    int hits(const Point* xyz,const float* r,const float* w,const float* dx,const int* ids,int n,const Box* region,int* out) const {
        const Box& target=region?*region:nodes[0].box;
        int k=0;
        for(int j=0;j<n;j++){
            const int i=ids[j];
            const End a(xyz[i],r[i],w?w[i]:0.,dx?dx[i]:0.,origin);
            const End b(xyz[i+1],r[i+1],w?w[i+1]:0.,dx?dx[i+1]:0.,origin);
            int first=int(order.size());
            if(region)visit<true>(0,a,b,target,first);
            else visit<false>(0,a,b,target,first);
            if(first<int(order.size())){out[2*k]=i;out[2*k+1]=first;++k;}
        }
        return k;
    }
};
}
extern "C" {
__declspec(dllexport) Motion* ear_build(int n,const M* d,const M* ear,const M* inv,const Point* p,int nv,const int* tri,int nt) noexcept {
    try{return new Motion(n,d,ear,inv,p,nv,tri,nt);}catch(...){return nullptr;}
}
__declspec(dllexport) int ear_hits(const Motion* tree,const Point* xyz,const float* r,const float* w,const float* dx,
    const int* ids,int n,const Box* region,int* out) noexcept {
    if(bool(region)!=tree->nodes.empty())return -1;
    return tree->hits(xyz,r,w,dx,ids,n,region,out);
}
__declspec(dllexport) void ear_free(Motion* tree) noexcept {delete tree;}
}
