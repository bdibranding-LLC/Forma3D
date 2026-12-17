// x64 Developer Command Prompt, run from the Forma directory:
// mkdir .temp\native
// cl /nologo /O2 /EHsc /std:c++17 /LD /Fo.temp\native\strand_contact.obj /Fe.temp\native\strand_contact_refit.dll tools\strand_contact.cpp
// Local-space BVH for repeated tests against a rigid groom. Each consecutive
// pair on one strand sweeps a ball of linearly interpolated radius. A hit is
// reported once per contacting segment, using its original first point index.
#include <algorithm>
#include <cmath>
#include <numeric>
#include <vector>

namespace {
struct Point { float v[3]; };

struct Vec {
    double x, y, z;
    explicit Vec(const Point& p): x(p.v[0]), y(p.v[1]), z(p.v[2]) {}
    Vec(double x, double y, double z): x(x), y(y), z(z) {}
    Vec operator+(Vec b) const { return {x+b.x, y+b.y, z+b.z}; }
    Vec operator-(Vec b) const { return {x-b.x, y-b.y, z-b.z}; }
    Vec operator*(double t) const { return {x*t, y*t, z*t}; }
    double dot(Vec b) const { return x*b.x + y*b.y + z*b.z; }
    Vec cross(Vec b) const { return {y*b.z-z*b.y, z*b.x-x*b.z, x*b.y-y*b.x}; }
    double norm2() const { return dot(*this); }
};

struct Box {
    float lo[3], hi[3];

    void extend(const Box& b) {
        for (int k=0; k<3; ++k) {
            lo[k] = std::min(lo[k], b.lo[k]);
            hi[k] = std::max(hi[k], b.hi[k]);
        }
    }
    bool touches(const Box& b) const {
        for (int k=0; k<3; ++k) if (lo[k] > b.hi[k] || hi[k] < b.lo[k]) return false;
        return true;
    }
    static Box triangle(const Point& a, const Point& b, const Point& c) {
        Box box;
        for (int k=0; k<3; ++k) {
            box.lo[k] = std::min(a.v[k], std::min(b.v[k],c.v[k]));
            box.hi[k] = std::max(a.v[k], std::max(b.v[k],c.v[k]));
        }
        return box;
    }
};

// For q(t) = w + d*t, minimize |q(t)|^2 - (r + t*dr)^2 on [0,1].
// Evaluate at the endpoints and at an interior minimum if it exists.
// In the edge case, q is measured relative to the infinite line and
// projection s(t) must lie on that edge. A minimum at a boundary of s
// is always covered in the separate vertex tests.
bool sweep(Vec w, Vec d, double r, double dr, double s=0., double ds=0.) {
    if (s>=0. && s<=1. && w.norm2()<=r*r) return true;
    if (s+ds>=0. && s+ds<=1. && (w+d).norm2()<=(r+dr)*(r+dr)) return true;
    const double A=d.norm2()-dr*dr, B=r*dr-w.dot(d);
    if (B<=0. || B>=A) return false;
    const double t=B/A, f=s+t*ds;
    if (f<0. || f>1.) return false;
    // At a zero-radius coplanar crossing w+d*t may retain a few ulps
    // from the projection. Allow a relative round-off bound only here.
    const double radius=r+t*dr;
    return (w+d*t).norm2() <= radius*radius + 1e-29*(w.norm2()+d.norm2());
}

struct Triangle {
    Vec p[3], e[3], normal;
    double factor[3], normalLength;
    Triangle(const Point& a, const Point& b, const Point& c):
        p{Vec(a),Vec(b),Vec(c)}, e{p[1]-p[0],p[2]-p[1],p[0]-p[2]},
        normal(e[0].cross(p[2]-p[0])), normalLength(std::sqrt(normal.norm2())) {
        for (int i=0;i<3;++i) factor[i] = e[i].norm2()>0. ? 1./e[i].norm2() : 0.;
    }
    bool overFace(Vec x) const {
        for (int i=0; i<3; ++i)
            if (e[i].cross(x-p[i]).dot(normal)<0.) return false;
        return true;
    }
    bool contact(Vec a, Vec b, double r, double endRadius) const {
        const Vec d=b-a;
        const double dr=endRadius-r;
        if (normalLength>0.) {
            const double fa=normal.dot(a-p[0]), fb=normal.dot(b-p[0]);
            const double ra=r*normalLength, rb=endRadius*normalLength;
            if ((fa>ra && fb>rb) || (fa < -ra && fb < -rb)) return false;
            // |signed plane distance| - radius is piecewise linear. Interior
            // minima can occur only at the plane crossing. The boundary of
            // the projected triangle is covered by the edge tests below.
            if (std::abs(fa)<=ra && overFace(a)) return true;
            if (std::abs(fb)<=rb && overFace(b)) return true;
            if (fa*fb<0. && overFace(a+d*(fa/(fa-fb)))) return true;
        }
        for (int i=0;i<3;++i) {
            const Vec w=a-p[i];
            if (sweep(w,d,r,dr)) return true;
            if (!factor[i]) continue;
            const double s=w.dot(e[i])*factor[i], ds=d.dot(e[i])*factor[i];
            if (std::max(s,s+ds)<0. || std::min(s,s+ds)>1.) continue;
            if (sweep(w-e[i]*s,d-e[i]*ds,r,dr,s,ds)) return true;
        }
        return false;
    }
};

struct Segment { Box box; int index; };
struct Node {
    Box box;
    int start, end, right;
};
struct Tree {
    std::vector<Point> points;
    std::vector<float> radii;
    std::vector<Segment> segments;
    std::vector<Node> nodes;

    Tree(const Point* p, const int* offsets, const float* r, int curves):
        points(p,p+offsets[curves]), radii(r,r+offsets[curves]) {
        segments.reserve(points.size());
        for (int j=0; j<curves; ++j) {
            for (int i=offsets[j]; i+1<offsets[j+1]; ++i) {
                segments.push_back({bounds(p,i),i});
            }
        }
        if (!segments.empty()) {
            nodes.reserve(segments.size()/3+1);
            build(0, int(segments.size()));
        }
    }

    Box bounds(const Point* p,int i) const {
        Box box;
        for (int k=0;k<3;++k) {
            box.lo[k]=std::min(p[i].v[k]-radii[i],p[i+1].v[k]-radii[i+1]);
            box.hi[k]=std::max(p[i].v[k]+radii[i],p[i+1].v[k]+radii[i+1]);
        }
        return box;
    }

    void refit(const Point* p) {
        std::copy(p,p+points.size(),points.begin());
        for (auto& segment:segments) segment.box=bounds(p,segment.index);
        for (int i=int(nodes.size())-1;i>=0;--i) {
            Node& node=nodes[i];
            if (node.right<0) {
                node.box=segments[node.start].box;
                for (int j=node.start+1;j<node.end;++j) node.box.extend(segments[j].box);
            } else {
                node.box=nodes[i+1].box;
                node.box.extend(nodes[node.right].box);
            }
        }
    }

    int build(int start,int end) {
        Box b=segments[start].box;
        for (int i=start+1;i<end;++i) b.extend(segments[i].box);
        const int id=int(nodes.size());
        nodes.push_back({b,start,end,-1});
        if (end-start>12) {
            int k=0;
            for (int i=1;i<3;++i) if (b.hi[i]-b.lo[i]>b.hi[k]-b.lo[k]) k=i;
            const int mid=start+(end-start)/2;
            std::nth_element(segments.begin()+start,segments.begin()+mid,segments.begin()+end,
                [k](const Segment& a, const Segment& b) {
                    return a.box.lo[k]+a.box.hi[k]<b.box.lo[k]+b.box.hi[k];
                });
            build(start,mid);
            const int right=build(mid,end);
            nodes[id].right=right;
        }
        return id;
    }

    bool visit(int id, const Box& box, const Triangle& tri, bool first, std::vector<int>& result) const {
        const Node& node=nodes[id];
        if (node.right>=0) {
            if (nodes[id+1].box.touches(box) && visit(id+1,box,tri,first,result)) return true;
            return nodes[node.right].box.touches(box) && visit(node.right,box,tri,first,result);
        }
        for (int j=node.start;j<node.end;++j) {
            const int i=segments[j].index;
            if (segments[j].box.touches(box) &&
                tri.contact(Vec(points[i]),Vec(points[i+1]),radii[i],radii[i+1])) {
                result.push_back(i);
                if (first) return true;
            }
        }
        return false;
    }

    int query(const Point* v, int count, const int* indices, int ntri, const double* matrix, bool first, int* out) const {
        if (nodes.empty() || ntri==0) return 0;
        std::vector<Point> transformed;
        if (matrix) {
            transformed.resize(count);
            for (int i=0; i<count; ++i) {
                for (int k=0; k<3; ++k) {
                    const double* m=matrix+k*4;
                    transformed[i].v[k]=float(m[0]*v[i].v[0]+m[1]*v[i].v[1]+m[2]*v[i].v[2]+m[3]);
                }
            }
            v=transformed.data();
        }
        std::vector<int> result;
        const Box& root=nodes.front().box;
        for (int j=0;j<ntri;++j,indices+=3) {
            const Point &a=v[indices[0]], &b=v[indices[1]], &c=v[indices[2]];
            const Box box=Box::triangle(a,b,c);
            if (root.touches(box) && visit(0,box,Triangle(a,b,c),first,result)) break;
        }
        std::sort(result.begin(),result.end());
        const auto end=std::unique(result.begin(),result.end());
        std::copy(result.begin(),end,out);
        return int(end-result.begin());
    }
};
}

extern "C" {
__declspec(dllexport) Tree* strand_tree(const Point* p, const int* offsets, const float* r, int curves) noexcept {
    try { return new Tree(p,offsets,r,curves); } catch (...) { return nullptr; }
}
__declspec(dllexport) int strand_hits(const Tree* tree, const Point* v, int count, const int* indices,
                                     int ntri, const double* matrix, int first, int* out) noexcept {
    try { return tree->query(v,count,indices,ntri,matrix,first!=0,out); } catch (...) { return -1; }
}
__declspec(dllexport) int strand_refit(Tree* tree, const Point* p, int n) noexcept {
    if (n!=tree->points.size()) return 0;
    tree->refit(p);
    return 1;
}
__declspec(dllexport) void strand_free(Tree* tree) noexcept { delete tree; }
}
