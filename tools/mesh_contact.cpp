// x64 Developer Command Prompt, run from the Forma directory:
// mkdir .temp\native
// cl /nologo /O2 /EHsc /std:c++17 /LD /Fo.temp\native\mesh_contact.obj /Fe.temp\native\mesh_contact_refit.dll tools\mesh_contact.cpp
// Reusable tree on a rigid mesh; transform each query mesh to that space.
// Surface intersections include contact at a single point or an edge.
#include <algorithm>
#include <cmath>
#include <memory>
#include <vector>

namespace {
struct Vec {
    double x, y, z;
    Vec operator-(Vec b) const { return {x-b.x,y-b.y,z-b.z}; }
    Vec operator*(double t) const { return {x*t,y*t,z*t}; }
    double dot(Vec b) const { return x*b.x+y*b.y+z*b.z; }
    Vec cross(Vec b) const { return {y*b.z-z*b.y,z*b.x-x*b.z,x*b.y-y*b.x}; }
    double norm2() const { return dot(*this); }
    double operator[](int k) const { return k==0 ? x : k==1 ? y : z; }
};

struct Box {
    Vec lo, hi;

    void extend(Vec q) {
        lo.x=std::min(lo.x,q.x); lo.y=std::min(lo.y,q.y); lo.z=std::min(lo.z,q.z);
        hi.x=std::max(hi.x,q.x); hi.y=std::max(hi.y,q.y); hi.z=std::max(hi.z,q.z);
    }
    bool touches(const Box& b) const {
        return lo.x<=b.hi.x && lo.y<=b.hi.y && lo.z<=b.hi.z
            && hi.x>=b.lo.x && hi.y>=b.lo.y && hi.z>=b.lo.z;
    }
};

struct Face {
    int a,b,c;
    Box bounds(const Vec* p) const {
        Box box={p[a],p[a]};
        box.extend(p[b]);
        box.extend(p[c]);
        return box;
    }
};

// Separating axes on two triangles. Keep axes unnormalized to avoid
// dividing by tiny near-parallel cross products. Project relative to a
// common origin in double precision. Allow 1e-12 scene units of roundoff
// on projections only, after checking strict AABB overlap.
struct Triangle {
    Vec p[3], e[3], n;

    Triangle(const Vec* v, Face f):
        p{v[f.a],v[f.b],v[f.c]}, e{p[1]-p[0],p[2]-p[1],p[0]-p[2]},
        n(e[0].cross(p[2]-p[0])) {}

    bool offPlane(const Triangle& b) const {
        const double d0=n.dot(b.p[0]-p[0]), d1=n.dot(b.p[1]-p[0]), d2=n.dot(b.p[2]-p[0]);
        double near=std::max(std::min({d0,d1,d2}),-std::max({d0,d1,d2}));
        return near>0. && near*near > 1e-24*n.norm2();
    }
    bool intersects(const Triangle& b) const {
        if (offPlane(b) || b.offPlane(*this)) return false;
        const Vec a1=p[1]-p[0],a2=p[2]-p[0],b0=b.p[0]-p[0],b1=b.p[1]-p[0],b2=b.p[2]-p[0];
        auto separated = [&](Vec axis) {
            const double l1=axis.dot(a1), l2=axis.dot(a2);
            const double r0=axis.dot(b0), r1=axis.dot(b1), r2=axis.dot(b2);
            const double gap=std::max(std::min({0.,l1,l2})-std::max({r0,r1,r2}),
                                      std::min({r0,r1,r2})-std::max({0.,l1,l2}));
            return gap>0. && gap*gap > 1e-24*axis.norm2();
        };
        // Include in-plane edge normals so coplanar tests never rely on
        // an angular tolerance to decide whether a 2D test is necessary.
        for (Vec aEdge:e) if (separated(n.cross(aEdge))) return false;
        for (Vec bEdge:b.e) if (separated(b.n.cross(bEdge))) return false;
        for (Vec aEdge:e) for (Vec bEdge:b.e)
            if (separated(aEdge.cross(bEdge))) return false;
        // Two collapsed faces may be parallel line segments or points.
        // Check their longitudinal and perpendicular offsets explicitly.
        if (n.norm2()==0. && b.n.norm2()==0.) {
            for (Vec axis:e)
                if (separated(axis) || separated(axis.cross(b0).cross(axis))) return false;
            for (Vec axis:b.e)
                if (separated(axis) || separated(axis.cross(b0).cross(axis))) return false;
        }
        return true;
    }
};

struct Record { Box box; int index; };
struct Node { Box box; int start, end, right; };
using Pairs=std::vector<int>;

struct Tree {
    std::vector<Vec> vertices;
    std::vector<Face> faces;
    std::vector<Record> records;
    std::vector<Node> nodes;

    Tree(const Vec* p,int n,const Face* f,int m): vertices(p,p+n), faces(f,f+m) {
        if (m) {
            records.reserve(m);
            for (int i=0;i<m;++i) records.push_back({f[i].bounds(p),i});
            nodes.reserve(m/2+1);
            build(0,m);
        }
    }
    int build(int start,int end) {
        Box box=records[start].box;
        for(int i=start+1;i<end;++i) {
            box.extend(records[i].box.lo);
            box.extend(records[i].box.hi);
        }
        const int id=int(nodes.size());
        nodes.push_back({box,start,end,-1});
        if (end-start>8) {
            const Vec d=box.hi-box.lo;
            const int k=d.x>=d.y && d.x>=d.z ? 0 : d.y>=d.z ? 1 : 2;
            const int mid=start+(end-start)/2;
            std::nth_element(records.begin()+start,records.begin()+mid,records.begin()+end,
                [k](const Record& a, const Record& b) {
                    return a.box.lo[k]+a.box.hi[k]<b.box.lo[k]+b.box.hi[k];
                });
            build(start,mid);
            const int right=build(mid,end);
            nodes[id].right=right;
        }
        return id;
    }
    void refit(const Vec* p) {
        std::copy(p,p+vertices.size(),vertices.begin());
        for (auto& record:records) record.box=faces[record.index].bounds(p);
        for (int i=int(nodes.size())-1;i>=0;--i) {
            Node& node=nodes[i];
            if (node.right<0) {
                node.box=records[node.start].box;
                for (int j=node.start+1;j<node.end;++j) {
                    node.box.extend(records[j].box.lo);
                    node.box.extend(records[j].box.hi);
                }
            } else {
                node.box=nodes[i+1].box;
                const Box& right=nodes[node.right].box;
                node.box.extend(right.lo);
                node.box.extend(right.hi);
            }
        }
    }
    bool visit(int id, const Box& box, const Triangle& tri, int queryID, bool first, Pairs& result) const {
        const Node& node=nodes[id];
        if (node.right>=0) {
            if (nodes[id+1].box.touches(box) && visit(id+1,box,tri,queryID,first,result)) return true;
            return nodes[node.right].box.touches(box) && visit(node.right,box,tri,queryID,first,result);
        }
        for (int j=node.start;j<node.end;++j) {
            const Record& record=records[j];
            if (record.box.touches(box) && tri.intersects(Triangle(vertices.data(),faces[record.index]))) {
                result.push_back(record.index);
                result.push_back(queryID);
                if (first) return true;
            }
        }
        return false;
    }
    void query(const Vec* v,int n,const Face* f,int m,const double* matrix,bool first,Pairs& result) const {
        if (nodes.empty() || m==0) return;
        const Box& root=nodes.front().box;
        std::vector<Vec> transformed;
        if (matrix) {
            transformed.resize(n);
            const auto affine=[&](const Vec& p,int k) {
                const double* row=matrix+k*4;
                return row[0]*p.x+row[1]*p.y+row[2]*p.z+row[3];
            };
            for (int i=0;i<n;++i) transformed[i]={affine(v[i],0),affine(v[i],1),affine(v[i],2)};
            v=transformed.data();
        }
        for (int j=0;j<m;++j) {
            const Box box=f[j].bounds(v);
            if (root.touches(box) && visit(0,box,Triangle(v,f[j]),j,first,result)) break;
        }
    }
};
}

extern "C" {
__declspec(dllexport) Tree* mesh_tree(const Vec* p, int n, const Face* f, int m) noexcept {
    try { return new Tree(p,n,f,m); } catch (...) { return nullptr; }
}
__declspec(dllexport) Pairs* mesh_hits(const Tree* tree, const Vec* v, int n, const Face* f,
                                      int m, const double* mat, int first,
                                      const int** data, size_t* size) noexcept {
    try {
        auto pairs=std::make_unique<Pairs>();
        tree->query(v,n,f,m,mat,first!=0,*pairs);
        *data=pairs->data();
        *size=pairs->size();
        return pairs.release();
    } catch (...) { return nullptr; }
}
__declspec(dllexport) int mesh_refit(Tree* tree, const Vec* p, int n) noexcept {
    if (n!=tree->vertices.size()) return 0;
    tree->refit(p);
    return 1;
}
__declspec(dllexport) void mesh_release(Pairs* pairs) noexcept { delete pairs; }
__declspec(dllexport) void mesh_free(Tree* tree) noexcept { delete tree; }
}
