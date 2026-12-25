"""Optics for Forma3D's fitted four-part eyes.

The optional Blender pass records the fit before joining the head. UE builds
ordinary, editable opaque materials on the two existing curved corneal disks.
The iris plane and aqueous chamber are virtual. No screen-color lookup, alpha
sorting, pivot convention or extra mesh is required.
"""
import re


def _role(name):
    match = re.fullmatch(r'Forma3D (Left|Right) (eye|iris|pupil|lid margins)', name or '')
    return match.groups() if match else (None, None)


def _waterline(mesh, np):
    # head_eyes.fit_eye builds twelve outward rings. The first half of
    # each ring is the bottom edge, starting at the nasal corner.
    if len(mesh.vertices) != 146 * 12 or mesh.uv_layers:
        return False
    ids = np.empty(len(mesh.loops), dtype=np.int32)
    mesh.loops.foreach_get('vertex_index', ids)
    row, col = np.divmod(ids, 146)
    # Unwrap the one segment crossing the nasal seam per corner.
    starts = np.empty(len(mesh.polygons), dtype=np.int32)
    mesh.polygons.foreach_get('loop_start', starts)
    maximum = np.maximum.reduceat(col, starts)
    end = np.append(starts[1:], len(ids))
    col[(col == 0) & (np.repeat(maximum, end-starts) == 145)] = 146
    uv = mesh.uv_layers.new(name='UVMap')
    uv.data.foreach_set('uv', np.column_stack((col/146., 1.-row/11.)).astype('f4').ravel())
    mesh.uv_layers.active = uv
    uv.active_render = True
    return True


def prepare_eyes(meshes):
    """Return optional metadata by material name for the FBX sidecar.

    Run once on individual glTF meshes before adding fallback UVs. The
    original aperture and both optical disks keep their UVs and colors.
    """
    import numpy as np

    parts, result = {}, {}
    for obj in meshes:
        mesh = obj.data
        if len(mesh.materials) != 1 or not mesh.materials[0]:
            continue
        name = mesh.materials[0].name
        side, role = _role(name)
        if role:
            parts.setdefault(side, {})[role] = (name, mesh)
            if role == 'lid margins' and _waterline(mesh, np):
                result[name] = {'waterlineUV': True}

    def positions(mesh):
        xyz = np.empty((len(mesh.vertices), 3), dtype='f4')
        mesh.vertices.foreach_get('co', xyz.ravel())
        return xyz[:, (0, 2)].astype('f8')  # horizontal and up, Blender axes

    # Convert the rig's millimetre gaze travel to the fitted disk space.
    centres = []
    for group in parts.values():
        if 'iris' in group:
            x = positions(group['iris'][1])[:,0]
            if len(x):
                centres.append(.5*(x.min()+x.max()))
    spacing = abs(centres[0]-centres[1]) if len(centres)==2 else 0.
    for group in parts.values():
        if not {'eye', 'iris', 'pupil'}.issubset(group):
            continue
        ename, eye = group['eye']
        name, iris = group['iris']
        pname, pupil = group['pupil']
        disk = positions(iris)
        center = .5 * (disk.max(0) + disk.min(0))
        radius = .5 * np.ptp(disk[:, 0])
        if radius <= 0 or not iris.uv_layers or not pupil.uv_layers:
            continue
        sample = {'inverseRadius':float(spacing/(62.*radius))} if spacing else {}
        pigment = iris.color_attributes.active_color
        if pigment is not None and pigment.domain in ('POINT', 'CORNER'):
            rgba = np.empty((len(pigment.data), 4), dtype='f4')
            pigment.data.foreach_get('color', rgba.ravel())
            r = np.linalg.norm(disk-center, axis=1)/radius
            if pigment.domain == 'CORNER':
                indices = np.empty(len(iris.loops), dtype=np.int32)
                iris.loops.foreach_get('vertex_index', indices)
                r = r[indices]
            band = rgba[(r > .53) & (r < .79), :3]
            if len(band):
                # Keep the chosen iris hue. The annulus already includes
                # ambient occlusion, which will be evaluated again in UE.
                sample['irisPigment'] = np.clip(np.median(band, axis=0)*1.53, .002, .75).tolist()
        if len(eye.vertices) == 23 * 73:
            grid = ((positions(eye)-center)/radius).reshape(23, 73, 2)
            for key, arc in [('lowerArc', grid[0]), ('upperArc', grid[-1])]:
                span = arc[abs(arc[:, 0]) <= 1.12]
                if len(span) >= 5 and np.ptp(span[:, 0]) > 1.:
                    sample[key] = np.polynomial.polynomial.polyfit(span[:,0], span[:,1], 2).tolist()
            if 'lowerArc' in sample and 'upperArc' in sample:
                # Nasal-to-temporal UVs run in opposite directions on the
                # two sides. Keep the signed limits in fitted iris radii.
                sample['scleraSpan'] = [float(grid[0,0,0]),float(grid[0,-1,0]),0.]
                result[ename] = {k:v for k,v in sample.items() if k != 'irisPigment'}
        # The pupil may be fitted slightly smaller than its original UVs.
        # Use one continuous optical function across the material boundary.
        uv = np.empty((len(pupil.loops), 2), dtype='f4')
        pupil.uv_layers.active.data.foreach_get('uv', uv.ravel())
        span = float(np.ptp(uv[:,0]))
        ratio = .5 * np.ptp(positions(pupil)[:,0])/radius
        if span > .01 and .12 < ratio < .75:
            sample['pupilRadius'] = float(ratio * .89)
        result[name] = dict(sample, diskScale=1.)
        result[pname] = dict(sample, diskScale=float(ratio/span) if span > .01 else 1.)
    return result


# Both surfaces meet at the same moving limbus. Evaluate pigment and
# lid shadow in the fixed socket frame on either side of that junction.
_JUNCTION = """
float occlusion = .68*exp(-above*2.22) + .15*exp(-below*7.5);
float shadeFactor = 1. - saturate(LidShade)*occlusion;
float3 haze = float3(.266,.25,.242) * (1.-.21*saturate(abs(socket.x)-.73));
"""

# Optical lengths below are in iris radii. Pixel derivatives follow the
# cap's local frame even if the owning head is rotated. The anterior and
# posterior interfaces use the indices of cornea and aqueous fluid.
_CORNEA = """
float2 xy = (EyeUV - 0.5) * (2.0 * DiskScale);
float edge = length(xy);
const float R = 1.43;
const float backR = 1.33;
float3 entry = float3(xy, sqrt(max(0.01, R*R - dot(xy,xy))));
float3 normalFront = entry / R;
float3 dx = ddx(EyePos), dy = ddy(EyePos);
float3 ex = ddx(entry), ey = ddy(entry);
float3 wt = dx * rsqrt(max(1e-18, dot(dx,dx)));
float3 lt = ex * rsqrt(max(1e-18, dot(ex,ex)));
float3 wn = cross(wt, dy), ln = cross(lt, ey);
wn *= rsqrt(max(1e-18, dot(wn,wn)));
ln *= rsqrt(max(1e-18, dot(ln,ln)));
float3 viewRay = lt * dot(EyeView,wt) + cross(ln,lt) * dot(EyeView,cross(wn,wt))
               + normalFront * max(0.015,abs(dot(EyeView,wn)));
float3 ray = refract(-normalize(viewRay), normalFront, 1.0/1.376);
float projection = dot(ray, entry);
float thickness = -projection - sqrt(max(0., projection*projection - R*R + backR*backR));
float3 back = entry + ray * thickness;
float3 fluid = refract(ray, normalize(back), 1.376/1.336);
float planeZ = R - clamp(IrisDepth, 0.42, 0.65);
float2 hit = back.xy + fluid.xy * (max(0., back.z - planeZ)/max(0.14,-fluid.z));
float2 p = lerp(xy, hit, saturate(RefractionStrength));
float r = length(p);
float theta = atan2(p.y,p.x + 0.000001) + Phase;

// The stroma's radiating bundles split around darker crypts. Filter the
// finer strands as their spacing approaches the pixel footprint.
float footprint = length(fwidth(p));
float detail = 1.0 - smoothstep(0.012,0.048,footprint);
float turn = theta + .014*sin(theta*13. + 3.*r) + .008*sin(theta*27. - 7.*r);
float arc = 0.50 + .035*sin(13.*theta) + .025*cos(23.*theta+1.) + .012*sin(39.*turn);
float collar = exp(-pow(abs(r-arc)/.051,2.));
float bundles = sin(39.*turn + 5.*r) * cos(12.*theta - 2.*r);
float fine = sin(91.*turn + 9.*r) * .15 + cos(141.*turn - 8.*r) * .115;
float crypts = smoothstep(.22,.86,cos(25.*turn) * sin(14.*turn + r*6.)) * collar;
float roll = cos(94.*r + 1.7*sin(7.*theta)) * smoothstep(.65,.88,r);
float rays = sin(17.*turn + .49*sin(7.*theta) - 3.4*r);
float structure = .20*bundles + detail*(.79*fine + .046*roll) - .42*crypts;
// Colour follows the fibres on the recessed, refracted iris. The pigment
// at the collarette is warmer than the outer stroma. Keep these terms in
// base colour so the studio key and shadowing drive the actual radiance.
float3 melanin = lerp(float3(1.14,1.08,.83),float3(.86,1.02,1.11),
                      smoothstep(.44,.92,r+.065*rays));
float3 stroma = IrisPigment.rgb * melanin * (1.02 + FiberContrast*(structure+.10*rays));
stroma += IrisPigment.rgb * float3(.46,.46,.29) * collar;
// The peripheral stroma is covered by a translucent transition into the
// conjunctiva. Its outer radius stays fixed on the moving cap at all angles.
float rad = edge + .008*bundles + .003*detail*rays;
float limbus = 1. - .59*smoothstep(.725,.888,rad);
float annulus = 1. - .18*smoothstep(.79,1.,r);
float pupil = clamp(PupilRadius,.17,.62);
float blur = clamp(footprint*.8,.013,.050);
float aperture = smoothstep(pupil-blur,pupil+blur,r);
float frill = smoothstep(pupil,pupil+.067,r+.009*bundles);
stroma *= .63 + .37*frill;

// Shadows stay attached to the lids while the entrance pupil moves.
float2 socket = xy + float2(ShiftX,ShiftY)*InverseRadius;
float3 terms = float3(1.,socket.x,socket.x*socket.x);
float above = max(0.,dot(terms,UpperArc.rgb)-socket.y);
float below = max(0.,socket.y-dot(terms,LowerArc.rgb));
// Approximate scattering through the exposed fibres, falling off toward
// the limbus. Do not brighten the pupil or bake a view-space catchlight.
float transmission = smoothstep(.08,1.12,above) * (1.-smoothstep(.72,1.,edge));
stroma *= 1. + saturate(StromalScatter)*transmission;
float3 pigment = lerp(float3(.0022,.0018,.0016), max(.0001,stroma)*limbus*annulus, aperture);
""" + _JUNCTION + """
float wide = clamp(LimbalWidth,.045,.21);
float aa = min(.035,footprint*.35);
float veil = smoothstep(.986-wide-aa,.986+aa,rad);
float3 boundary = lerp(pigment,haze,veil);
return saturate(boundary * BaseTint.rgb * shadeFactor);
"""

# One tear film spans the three opaque optical layers. Disk UVs are
# centred and circular, while the sclera is unwrapped between the lids.
# Express both in the same fitted socket frame before applying the light.
_FILM_DISK = """
float2 optical = (EyeUV-.5)*2.*DiskScale;
float2 socket = optical + float2(ShiftX,ShiftY)*InverseRadius;
float u = saturate((socket.x-Span.x)/(Span.y-Span.x));
float3 arcTerms = float3(1.,socket.x,socket.x*socket.x);
float hi = dot(arcTerms,UpperArc.rgb);
float lo = dot(arcTerms,LowerArc.rgb);
float bottom = saturate((socket.y-lo)/max(.025,hi-lo));
"""

_FILM_WHITE = """
float u = saturate(EyeUV.x);
float bottom = 1.-saturate(EyeUV.y);
float sx = lerp(Span.x,Span.y,u);
float3 arcTerms = float3(1.,sx,sx*sx);
float hi = dot(arcTerms,UpperArc.rgb);
float lo = dot(arcTerms,LowerArc.rgb);
float2 socket = float2(sx,lerp(lo,hi,bottom));
float2 optical = socket-float2(ShiftX,ShiftY)*InverseRadius;
"""

_FILM = """
float top = 1.-bottom;
float radial = length(optical);
float dome = 1.-smoothstep(.52,.99,radial);
float margin = min(bottom,top*1.52);
float lake = 1.-smoothstep(.044,.155,u);
float wet = saturate(Moisture*max(.88*lake,1.-smoothstep(.016,.111+.09*lake,margin)));
"""

_FILM_NORMAL = """
// A spherical globe carries a more curved corneal apex. The refractive
// pigment and the reflected light share a centre, even during a glance.
float2 n = socket / (float2(12.8,13.4)*max(.04,InverseRadius));
n += .132*optical*dome;
float forward = sqrt(max(.025,1.-dot(n,n)));
float fade = 1.-smoothstep(.028,.103,fwidth(bottom));
float sweep = exp2(-580.*(bottom-.047)*(bottom-.047));
float upper = exp2(-820.*(top-.034)*(top-.034));
float ripple = .026*sin(86.*u+Phase)+.012*cos(177.*u);
float bevel = smoothstep(.032,.18,min(u,1.-u))*saturate(Moisture)*fade;
n.y += (.235*sweep-.152*upper)*(1.+ripple)*bevel;
n.x += ripple*wet*bevel;
// The tangent bases differ across the meshes, including mirrored UVs.
// Transform a single head-local normal into each surface's own basis.
float3 localN = normalize(float3(n.x,forward,n.y));
float3 worldN = normalize(TransformLocalVectorToWorld(Parameters,localN));
float3 tangentN = TransformWorldVectorToTangent(Parameters.TangentToWorld,worldN);
float keep = 1.-smoothstep(1.48,2.10,abs(socket.x));
return normalize(lerp(float3(0.,0.,1.),tangentN,keep));
"""

_SURFACE = """
float u = saturate(EyeUV.x);
float bottom = 1. - saturate(EyeUV.y);
float top = saturate(EyeUV.y);
float lake = 1. - smoothstep(.042,.17,u);
float rim = min(bottom,1.44*top);
float pooled = 1. - smoothstep(.018,.107+.10*lake,rim);
float wet = saturate(max(.91*lake,pooled)*Moisture);
"""

# The aperture UV runs downward. The concave strip of fluid between
# sclera and lid sweeps the reflection through a wider range of angles.
# It is lit by the same light sources as the cap, never by a decal.
_MENISCUS = _SURFACE + """
float band = 1.-smoothstep(.028,.095,fwidth(EyeUV.y));
float sweep = exp2(-490.*(bottom-.055)*(bottom-.055));
float upper = exp2(-840.*(top-.035)*(top-.035));
float ripple = .024*sin(86.*u + Phase) + .012*cos(177.*u);
float slope = (.33*upper-.47*sweep)*(1.+ripple);
float taper = smoothstep(.035,.19,min(u,1.-u));
return normalize(float3(ripple*pooled,slope,0.)*band*taper*saturate(Moisture) + float3(0.,0.,1.));
"""

_SCLERA = _SURFACE + """
float3 white = Pigment.rgb;
float corners = max(1.-smoothstep(.10,.33,u),smoothstep(.69,.99,u));
float inner = length(float2((u-.055)*10.,(bottom-.45)*1.6));
float duct = 1.-smoothstep(.27,1.02,inner);
float3 pink = float3(.278,.084,.076);
// The captured vertex tint includes the orbital shadow. Restore a little
// diffusely scattered light without bleaching the inner corner.
white = lerp(white, float3(.37,.352,.334), (.21-.105*corners)*(1.-duct));
white = lerp(white, pink, duct*.68);
float shade = .23*exp(-top*8.) + .073*exp(-bottom*20.);
white *= 1.-shade*saturate(LidShade);
// Fine conjunctival vessels enter from the corners and fade toward the limbus.
float a = min(u,1.-u);
float w = bottom + .047*sin(a*37.+Phase) + .019*sin(a*83.-bottom*8.);
float d = abs(frac(w*3.2+Phase+.17*sin(a*20.))-.5);
float capillary = abs(frac(w*3.2+Phase+.17*sin(a*20.)+max(a-.09,0.)*2.35)-.5);
float visible = (1.-smoothstep(.012,.037,length(fwidth(EyeUV))))*corners*(1.-duct);
float veins = 1.-smoothstep(.012,.042,d);
veins += .48*(1.-smoothstep(.004,.026,capillary))*smoothstep(.087,.11,a);
white += float3(.030,-.017,-.013)*veins*visible*smoothstep(.08,.21,rim);
white += float3(.017,.013,.012)*wet + float3(.014,.008,.006)*wet*lake;
"""

_SCLERA_MATCH = """
float sx = lerp(Span.x,Span.y,u);
float3 terms = float3(1.,sx,sx*sx);
float hi = dot(terms,UpperArc.rgb);
float lo = dot(terms,LowerArc.rgb);
float2 socket = float2(sx,lerp(lo,hi,bottom));
float above = max(0.,hi-socket.y);
float below = max(0.,socket.y-lo);
""" + _JUNCTION + """
// Blend into the measured off-white outside the optical zone. Leave
// the red tear duct and its surrounding vessels visible at the nose.
float contact = (1.-smoothstep(1.07,1.68,abs(sx)))*(1.-duct);
white = lerp(white,haze*shadeFactor,contact);
"""

_SCLERA_FINISH = """
return saturate(white * BaseTint.rgb);
"""

_MARGIN = """
float along = min(EyeUV.x,1.-EyeUV.x)*2.;
float lowerRim = 1.-step(.5,EyeUV.x);
float lake = 1.-smoothstep(.032,.16,along);
float row = saturate(EyeUV.y)*11.;
// Fluid pools in the lower shelf and at the tear duct. Keep the upper
// lash bed dry so that a highlight does not follow the entire lid.
float reach = 1.44+.76*lowerRim+.64*lake+.08*sin(32.*along);
float wet = saturate((1.-smoothstep(.53,reach,row))*Moisture);
"""

_RIM_NORMAL = _MARGIN + """
// The unwrap reverses at the corner. Its V direction always runs away
// from the globe, so both rims roll from the tear film into the skin.
float band = 1.-smoothstep(.24,1.15,fwidth(row));
float slide = row-.81-.17*lowerRim;
float meniscus = slide*exp2(-2.75*slide*slide);
float pores = sin(along*952.+3.14*row)*cos(36.*row-237.*along);
float micro = pores*(1.-smoothstep(.0007,.0038,fwidth(along)))*(1.-wet);
float groove = row-6.05+.26*sin(5.8*along);
float roll = (1.-lowerRim)*exp2(-1.38*groove*groove)*groove;
float extent = smoothstep(.03,.21,along)*(1.-smoothstep(.75,.99,along));
return normalize(float3(.012*micro,band*extent*(.59*meniscus*wet-.41*roll)+.018*micro,1.));
"""

_LID = _MARGIN + """
float3 edge = Pigment.rgb;
// The inner rim is thin, vascular tissue. Taper the correction into the
// sampled skin instead of drawing a dark stripe across the join.
float inner = 1.-smoothstep(1.2,4.9,row);
float vessels = sin(96.*along+row)*sin(48.*along+1.9*row);
float3 vascular = edge*float3(.76,1.04,1.15) + float3(.009,.012,.014);
edge = lerp(edge, vascular, inner);
edge += inner*float3(.013,-.003,.001)*vessels;
edge *= lerp(float3(1.,1.,1.),float3(.96,1.08,1.11),wet);
float plate = (1.-lowerRim)*smoothstep(.07,.25,along)*(1.-smoothstep(.75,.98,along));
// The hood shadows the recessed crease. As the eye closes the plate
// unfolds and the crease loses contrast, leaving the wet rim intact.
float crease = row-6.05+.26*sin(5.8*along);
float shelf = exp2(-.86*(row-3.9)*(row-3.9));
float trough = exp2(-1.67*crease*crease);
float openWeight = 1.-smoothstep(.05,.98,Closure);
float contour = plate*openWeight*(.72+.28*smoothstep(.24,.68,along));
edge *= 1.+contour*(float3(.072,.126,.158)*shelf-float3(.40,.44,.43)*trough);
edge *= 1.-plate*.24*exp2(-1.04*(row-1.87)*(row-1.87));
float transition = (1.-smoothstep(.35,2.5,row))*(1.-lake);
edge = lerp(edge, float3(.32,.145,.118), .20*lowerRim*transition);
float fine = sin(1821.*along + row*6.)*sin(133.*along + row*28.);
float visible = 1.-smoothstep(.0009,.0029,fwidth(along));
float grain = sin(759.*along + row*2.8)*cos(318.*along - row*4.1);
edge *= 1. + visible * (.026*fine+.025*grain) * (1.-wet);
"""


def build_eye(mat, props, node, wire, product, color, config):
    """Wire a recognized fitted eye. The caller recompiles and saves it."""
    side, role = _role(props.get('name'))
    if not role or props.get('textured') or not props.get('vertex'):
        return False
    if role == 'lid margins' and not props.get('waterlineUV'):
        return False

    import unreal as u

    def scalar(label, default, y):
        return node('ScalarParameter', -1130, y, parameter_name=label, default_value=float(default))

    def vector(label, key, default, y):
        return node('VectorParameter', -1130, y, parameter_name=label,
                    default_value=u.LinearColor(*props.get(key, default), 1.))

    def custom(label, code, kind, y, **signals):
        terms = []
        for key in signals:
            term = u.CustomInput()
            term.set_editor_property('input_name', key)
            terms.append(term)
        expr = node('Custom', -480, y, code=code, description=label, inputs=terms,
                    output_type=getattr(u.CustomMaterialOutputType, kind))
        for key, source in signals.items():
            if not u.MaterialEditingLibrary.connect_material_expressions(source, '', expr, key):
                raise RuntimeError('Could not connect eye material input '+key)
        return expr

    uv = node('TextureCoordinate', -1130, -410)
    phase = .37 if side == 'Left' else 1.93
    disk = role in ('iris','pupil')
    film = disk or (role == 'eye' and props.get('scleraSpan'))
    if film:
        span = [-2.4,2.4,0.] if side == 'Left' else [2.4,-2.4,0.]
        common = dict(EyeUV=uv,
                      UpperArc=vector('Upper lid curve','upperArc',[.58,-.04,-.15],300),
                      LowerArc=vector('Lower lid curve','lowerArc',[-.99,.03,.13],510),
                      ShiftX=scalar('Gaze offset X',0.,2350),
                      ShiftY=scalar('Gaze offset Y',0.,2500),
                      InverseRadius=node('Constant',-1130,2650,r=float(props.get('inverseRadius',.18))))
        if disk:
            common['DiskScale'] = node('Constant',-1130,730,r=float(props.get('diskScale',1.)))
        phase_node = node('Constant',-1130,860,r=phase)
        span_node = vector('Eye span','scleraSpan',span,2820)
        moisture = scalar('Tear volume',1.,3040)
        surface = dict(common, Span=span_node, Moisture=moisture)
        film_code = (_FILM_DISK if disk else _FILM_WHITE) + _FILM
        wire(custom('Continuous tear surface',film_code+_FILM_NORMAL,
                    'CMOT_FLOAT3',560,Phase=phase_node,**surface),'NORMAL')
        def finish(label, inside, outside, pooled, y):
            code = film_code + 'return lerp(lerp(Outside,Cornea,dome),Pooled,wet);'
            return custom(label+' falloff',code,'CMOT_FLOAT1',y,Cornea=scalar(label,inside,y),
                          Outside=node('Constant',-865,y,r=outside),
                          Pooled=node('Constant',-865,y+73,r=pooled),**surface)
        rough = finish('Corneal roughness',.129,.161,.092,1890)
        spec = finish('Corneal specular',.47,.38,.49,2040)
    if role in ('iris', 'pupil'):
        pigment = custom('Cornea and aqueous refraction', _CORNEA, 'CMOT_FLOAT3', -610,
                         EyeView=node('CameraVectorWS', -1130, -240),
                         EyePos=node('WorldPosition', -1130, -100), BaseTint=color,
                         IrisPigment=vector('Iris pigment','irisPigment',[.070,.024,.015],90),
                         Phase=phase_node,
                         PupilRadius=scalar('Pupil radius', props.get('pupilRadius',.34),990),
                         IrisDepth=scalar('Iris depth',.545,1140),
                         RefractionStrength=scalar('Refraction strength',1.,1290),
                         FiberContrast=scalar('Iris fiber contrast',1.,1440),
                         LidShade=scalar('Lid shadow',.92,1590),
                         StromalScatter=scalar('Stromal scatter',.43,1740),
                         LimbalWidth=scalar('Limbal width',.135,2200),
                         **common)
    elif film:
        pigment = custom('Sclera and lacrimal lake', _SCLERA+_SCLERA_MATCH+_SCLERA_FINISH,
                         'CMOT_FLOAT3', -610, EyeUV=uv, Moisture=moisture,
                         Pigment=node('VertexColor',-1130,30), BaseTint=color,
                         Phase=phase_node, LidShade=scalar('Lid shadow',.92,1540),
                         Span=span_node, UpperArc=common['UpperArc'], LowerArc=common['LowerArc'])
    else:
        lid = role == 'lid margins'
        if lid:
            from cinematic_skin import _profile, _projection, FACE_REGIONS, SKIN_TINT
            mat.set_editor_property('shading_model', u.MaterialShadingModel.MSM_SUBSURFACE_PROFILE)
            mat.set_editor_property('subsurface_profile', _profile(u, mat))
        inputs = dict(EyeUV=uv, Moisture=scalar('Tear volume',1.,-190))
        pigment_inputs = dict(inputs, Pigment=node('VertexColor',-1130,30), BaseTint=color)
        if lid:
            pigment_inputs['Closure'] = scalar('Lid closure',0.,1250)
            scatter = custom('Lid to skin diffusion', _MARGIN + """
return lerp(Inner, .48+.028*lowerRim, smoothstep(1.6,7.8,row));
""", 'CMOT_FLOAT1', 870, Inner=scalar('Lid scatter',.60,895), **inputs)
            wire(scatter,'OPACITY')
            wire(custom('Rolled lid edge', _RIM_NORMAL, 'CMOT_FLOAT3', 530, **inputs), 'NORMAL')
            position = node('LocalPosition', -1710, -930, included_offsets=u.PositionIncludedOffsets.EXCLUDE_OFFSETS)
            pigment_inputs['FaceMM'] = custom('Eye frame in mm', _projection(config),
                                               'CMOT_FLOAT3', -940, LocalCm=position)
            # Keep the waterline vascular. At the outer rings match the
            # projected face colour as well as the source texel.
            lid_finish = _LID + """
float3 base = edge * BaseTint.rgb;
float blend = smoothstep(1.,4.25,row);
{
float tissue = 1.;
float sweat = 0.;
""" + FACE_REGIONS + SKIN_TINT + """
}
return saturate(lerp(edge * BaseTint.rgb,base,blend));
"""
        else:
            phase_node = node('Constant', -1130, 215, r=phase)
            pigment_inputs.update(Phase=phase_node,
                                  LidShade=scalar('Lid shadow',.92,355))
            sclera = _SCLERA
            sclera += _SCLERA_FINISH
            meniscus = custom('Tear meniscus', _MENISCUS, 'CMOT_FLOAT3', 530,
                              Phase=phase_node, **inputs)
            wire(meniscus, 'NORMAL')
        pigment = custom('Waterline' if lid else 'Sclera and lacrimal lake',
                         lid_finish if lid else sclera, 'CMOT_FLOAT3', -610, **pigment_inputs)
        code = _MARGIN if lid else _SURFACE
        rough_inputs = dict(inputs, Dry=scalar('Surface roughness', .50 if lid else .166,535))
        finish = 'return lerp(Dry, .084, wet);'
        if lid and props.get('edgeRoughness'):
            # Opaque lid FBX alpha carries the skin atlas sample. Apply the
            # same orbital oil response as the face, retaining the wet rim.
            rough_inputs['SkinRough'] = product(pigment_inputs['Pigment'],
                                               node('Constant',-940,1110,r=1.),-720,1100,'A')
            finish = """
float surface = clamp(SkinRough,.28,.79);
surface -= max(0.,surface-.395)*(.53-.11*abs(along-.5));
return lerp(lerp(Dry,surface,smoothstep(3.,9.,row)),.084,wet);
"""
        rough = custom('Tear film roughness', code+finish, 'CMOT_FLOAT1', -90, **rough_inputs)
        spec = custom('Tear film specular', code+'return lerp(Dry, .49, wet);',
                      'CMOT_FLOAT1', 220, Dry=scalar('Surface specular', .38 if lid else .34,695),
                      **inputs)
    wire(pigment, 'BASE_COLOR')
    wire(rough, 'ROUGHNESS')
    wire(spec, 'SPECULAR')
    return True
