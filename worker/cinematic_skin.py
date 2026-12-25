"""UE 5.7 face material for a local, forward (+Y), upright (+Z) head.

Pass the character's left and right eye centers in local UE centimetres.
The red channel in this skin atlas stores scattering coverage, not occlusion.
Only the graph builder needs Unreal. Pose conversion is also usable offline.
"""
from math import dist, isfinite


PARAMETERS = tuple('Wrinkle' + part + side
                   for part in ('Brow', 'Orbit', 'Cheek', 'Smile')
                   for side in ('Left', 'Right')) + ('WrinkleMouth',)


def weights(pose):
    """Convert an expression to independent material scalars, including all resets."""
    def clamp(value):
        if not isfinite(value):
            raise ValueError('Expression weights must be finite')
        return max(0., min(1., value))

    def read(name):
        return clamp(float(pose.get(name, 0.)))

    smile, jaw, purse, squint = map(read, ('smile', 'jawOpen', 'pucker', 'squint'))
    values = {}
    for side in ('Left', 'Right'):
        blink, brow = read('blink'+side), read('brow'+side)
        values['WrinkleBrow'+side] = min(1.,max(-.6,float(pose.get('brow'+side,brow))))
        values['WrinkleOrbit'+side] = clamp(.57*blink + .78*squint + .32*smile)
        values['WrinkleCheek'+side] = clamp(.67*smile + .44*squint + .15*blink)
        values['WrinkleSmile'+side] = clamp(.94*smile + .18*jaw + .11*purse)
    values['WrinkleMouth'] = clamp(purse + .36*jaw + .13*smile)
    return values


def _projection(config):
    left, right = (tuple(map(float, config[k])) for k in ('eyeLeftCm', 'eyeRightCm'))
    if len(left) != 3 or len(right) != 3 or not all(map(isfinite, left+right)):
        raise ValueError('Expected two local XYZ eye centers in cm')
    spacing = dist(left, right)
    if spacing < .01 or left[0] <= right[0]:
        raise ValueError('Expected the anatomical left eye on local positive X')
    # Work in a canonical 62 mm interocular frame. Derive vertical and depth
    # relative to the measured eye line rather than assuming exact symmetry.
    def literal(v):
        return 'float3(' + ','.join(format(n, '.9f') for n in v) + ')'

    center = literal([(a+b)*.5 for a, b in zip(left, right)])
    axis = literal([(a-b)/spacing for a, b in zip(left, right)])
    return f"""
float3 d = (LocalCm.xyz - {center}) * {62./spacing:.9f};
float3 lateral = {axis};
float3 forwardAxis = normalize(cross(float3(0,0,1), lateral));
float3 upAxis = cross(lateral, forwardAxis);
return float3(dot(d,lateral), dot(d,upAxis), dot(d,forwardAxis));
"""


# Signed relief in canonical mm. Local compact folds sit inside broader tissue
# compression. Mirror the masks but not the small changes of fold direction.
_FOLDS = """
float x = FaceMM.x, a = abs(x), y = FaceMM.y;
float side = smoothstep(-6.,6.,x);
float brow = saturate(lerp(WrinkleBrowRight, WrinkleBrowLeft, side));
float orbit = saturate(lerp(WrinkleOrbitRight, WrinkleOrbitLeft, side));
float cheek = saturate(lerp(WrinkleCheekRight, WrinkleCheekLeft, side));
float smile = saturate(lerp(WrinkleSmileRight, WrinkleSmileLeft, side));
float front = smoothstep(-43.,-16.,FaceMM.z) * (1.-smoothstep(52.,65.,a));
float drift = .21*sin(x*.43+y*.19) + .14*sin(y*.71-x*.76);

// Three staggered frontalis folds and the short inner brow compression.
float level = y + .004*a*a + .62*sin(.158*x+.6) + drift;
float3 f = (level-float3(27.6,33.1,38.9))/float3(.65,.71,.59);
float crest = dot(exp2(-f*f), float3(.78,1.,.57));
float lift = exp2(-.004*(y-31.)*(y-31.));
float inner = a-3.4-.113*(y-11.)+drift;
float furrow = exp2(-1.8*inner*inner-.021*(y-12.)*(y-12.));
float h = brow*((.013*lift-.081*crest)*exp2(-.0012*x*x)-.059*furrow);
h -= .21*furrow*saturate(-lerp(WrinkleBrowRight,WrinkleBrowLeft,side));

// Radial canthal fan. Fade out before reaching the actual eyelid rim.
float outer = a-46.;
float3 rays = (y+1.6+drift+outer*float3(-.24,.114,.54))/float3(.48,.52,.59);
float fan = dot(exp2(-rays*rays),float3(.58,.97,.83));
h -= .071*orbit*fan*smoothstep(.2,3.8,outer)*exp2(-.009*outer*outer);
float eye = a-32.;
float bag = y + 10.8 - .016*eye*eye - .2*sin(.39*x)+drift;
float crescent = exp2(-.005*eye*eye)*(1.-smoothstep(-8.,-5.8,y));
h += cheek*crescent*(.046*exp2(-.098*(bag+3.1)*(bag+3.1))
                   -.085*exp2(-1.8*bag*bag)-.033*exp2(-2.*(bag+2.1)*(bag+2.1)));

// The nasolabial arc follows the sides of the mouth as the cheeks rise.
float q = -y-42.;
float lineDist = a - (14.4 + .57*q - .0046*q*q) + drift;
float arc = smoothstep(-3.,5.,q)*(1.-smoothstep(30.,44.,q));
h += smile*arc*(.092*exp2(-.12*(lineDist-3.3)*(lineDist-3.3))-.149*exp2(-.78*lineDist*lineDist));
float lip = y + 71. - .004*x*x;
float rings = exp2(-.0045*x*x-.035*(abs(lip)-9.)*(abs(lip)-9.))*smoothstep(5.5,8.,abs(lip));
float fluting = sin(1.05*x-.039*x*abs(lip)+drift);
h -= saturate(WrinkleMouth)*.055*rings*exp2(-6.*fluting*fluting);
return front*clamp(h,-.17,.12);
"""


# Use the identical anatomical frame and pigment transform on the lid
# skirt. Its vertex colours come from the neighbouring albedo texels.
FACE_REGIONS = """
float a = abs(FaceMM.x), y = FaceMM.y;
float front = smoothstep(-48.,-18.,FaceMM.z)*(1.-smoothstep(52.,68.,a))*tissue;
float bridge = exp2(-.008*a*a-.00135*(y+22.)*(y+22.));
float forehead = exp2(-.0011*a*a-.003*(y-34.)*(y-34.));
float cheek = exp2(-.0024*(a-35.)*(a-35.)-.002*(y+27.)*(y+27.));
float lipY = y + 71. - .004*a*a;
float lip = exp2(-.0017*a*a-.035*lipY*lipY)*front;
// Track the orbital rim, including the downward turn towards the nose.
// The tear film and moving lid margin have their own materials.
float ex = a-31.;
float socket = front*exp2(-.0039*ex*ex);
float trough = y+10.6-.015*ex*ex-.085*ex;
float lower = socket*exp2(-.041*trough*trough);
float upper = socket*exp2(-.048*(y-7.6)*(y-7.6));
float tip = exp2(-.007*a*a-.007*(y+39.)*(y+39.));
"""

SKIN_TINT = """
float warmth = smoothstep(.12,.58,(base.r-base.g)/max(.04,base.r));
base *= 1.+tissue*warmth*(1.-.86*lip)*float3(-.089,.022,.091);
float flush = front*(.017*cheek+.022*tip)+sweat*(.041+.035*cheek);
base *= float3(1.+flush,1.-.48*flush,1.-.21*flush);
base *= 1.-lower*float3(.092,.088,.046)-upper*float3(.072,.084,.063);
"""

# Use the measured normal's high frequencies for pore relief. Derive the
# additional signed slope in the local tangent frame of each UV island.
_FINISH = """
float tissue = smoothstep(.03,.36,Pack.r);
""" + FACE_REGIONS + """
float chin = exp2(-.003*a*a-.0036*(y+94.)*(y+94.));
float oil = saturate(front*(.8*bridge+.56*forehead+.42*tip+.3*chin)+.48*lip+.18*lower);
float valley = saturate(-FoldMM*7.);
float3 du = ddx(FaceMM), dv = ddy(FaceMM);
float2 uvx = ddx(UV0.xy), uvy = ddy(UV0.xy);
float2 dh = float2(ddx(FoldMM),ddy(FoldMM));
float3 U = du*uvy.y - dv*uvx.y, V = dv*uvx.x - du*uvy.x;
float invLen = rcp(max(1.e-8,length(U)));
float3 axisU = U*invLen;
float skew = dot(axisU,V);
float hU = (dh.x*uvy.y-dh.y*uvx.y)*invLen;
float hV = (dh.y*uvx.x-dh.x*uvy.x-hU*skew)/max(1.e-8,length(V-skew*axisU));
float handed = sign(uvx.x*uvy.y-uvx.y*uvy.x);
float2 slope = clamp(handed*float2(hU,hV),-.17,.17);
float pores = clamp(1.+front*(.24*cheek+.16*bridge+.11*forehead)+.22*lower-.14*lip,.86,1.26);
float2 relief = MapN.xy*pores*NormalGain - slope*tissue;
// Anchored to the head, with a broad oil film and sparse anisotropic
// microdroplets. Fade subpixel beads instead of shimmering at distance.
float2 xy = FaceMM.xy;
float sweat = saturate(Exertion)*front*saturate(.16+.93*forehead+.78*bridge+.91*cheek);
float variation = .70+.16*sin(xy.x*.62+sin(xy.y*.44))+.13*sin(xy.y*.73+xy.x*.36);
float2 field = xy*float2(.48,.42)+.13*sin(xy.yx*.86);
float3 seed = frac(floor(field).xyx*float3(.1031,.1030,.0973));
seed += dot(seed,seed.yzx+33.33);
float3 jitter = frac((seed.xxy+seed.yzz)*seed.zyx);
float2 q = (frac(field)-.5-(jitter.xy-.5)*.54)/(.070+.146*jitter.z*jitter.z);
float bead = (1.-smoothstep(.24,1.,dot(q,q)))*smoothstep(.39,.8,jitter.z);
bead *= sweat*(1.-smoothstep(.12,.49,length(fwidth(field))));
relief += .72*bead*clamp(q,-1.,1.);
SkinNormal = normalize(float3(relief,max(.08,MapN.z)));
// Preserve the measured roughness variation along the fine relief.
// Compress the dry orbital band without replacing the underlying map.
float baseRough = Pack.g*RoughnessGain;
float poreEdges = min(.039,dot(relief,relief)*.72);
float dry = baseRough + poreEdges + .029*valley;
dry -= max(0.,baseRough-.395)*saturate(.60*lower+.55*upper);
dry -= .065*oil+.043*lip+.021*cheek*front;
dry += clamp(SkinRoughnessOffset,-.12,.12);
SkinRoughness = lerp(baseRough,clamp(dry,.28,.79),tissue);
SkinSpecular = lerp(.37,.36+.074*oil+.044*lip+.026*lower,tissue);
SkinRoughness = lerp(SkinRoughness,.235,sweat*variation);
SkinRoughness = lerp(SkinRoughness,.065,bead);
SkinSpecular = lerp(SkinSpecular,.53,saturate(.62*sweat+bead));
// Vary the scattering radius over the softer pads and the thin, curved
// skin of the lids and nose. Preserve narrow expression folds in shadow.
float diffusion = .68+.19*front*cheek+.15*lip+.16*front*tip+.18*lower+.10*upper;
SkinScatter = saturate(Pack.r*diffusion*(1.-.34*valley)*clamp(SkinScatterStrength,0.,1.5));
// Limit the orange cast on warm atlases in linear light. Keep vermilion,
// preserve the original albedo detail and leave non-skin texels alone.
float3 base = Pigment.rgb;
""" + SKIN_TINT + """
return base*(1.-.071*valley*tissue);
"""


def _profile(u, mat):
    folder = mat.get_path_name().rsplit('/', 1)[0]
    name = 'SSP_FormaFace'
    if u.EditorAssetLibrary.does_asset_exist(folder+'/'+name):
        return u.load_asset(folder+'/'+name)
    profile = u.AssetToolsHelpers.get_asset_tools().create_asset(
        name, folder, u.SubsurfaceProfile, u.SubsurfaceProfileFactory())
    settings = profile.get_editor_property('settings')
    settings.set_editor_property('mean_free_path_distance', .179)
    settings.set_editor_property('mean_free_path_color', u.LinearColor(1., .405, .245, 1.))
    settings.set_editor_property('world_unit_scale', 1.)
    settings.set_editor_property('surface_albedo', u.LinearColor(.53, .245, .168, 1.))
    # Mix a narrower reflection from the surface oil film into the broad
    # epidermal lobe. Both inherit the local roughness and sweat controls.
    settings.set_editor_property('roughness0', .69)
    settings.set_editor_property('roughness1', 1.25)
    settings.set_editor_property('lobe_mix', .71)
    profile.set_editor_property('settings', settings)
    if not u.EditorAssetLibrary.save_loaded_asset(profile, False):
        raise RuntimeError('Could not save skin diffusion profile')
    return profile


def build_skin(mat, props, node, wire, product, sample, color, config):
    """Wire the full opaque skin material, leaving compilation to the caller."""
    import unreal as u

    def custom(title, code, width, x, y, inputs, outputs=()):
        def kind(n):
            return getattr(u.CustomMaterialOutputType, 'CMOT_FLOAT'+str(n))

        pins = []
        for name in inputs:
            pin = u.CustomInput()
            pin.set_editor_property('input_name', name)
            pins.append(pin)
        extra = []
        for name, channels in outputs:
            pin = u.CustomOutput()
            pin.set_editor_property('output_name', name)
            pin.set_editor_property('output_type', kind(channels))
            extra.append(pin)
        n = node('Custom', x, y, description=title, output_type=kind(width),
                 code=code, inputs=pins, additional_outputs=extra)
        for name, source in inputs.items():
            if not u.MaterialEditingLibrary.connect_material_expressions(source, '', n, name):
                raise RuntimeError('Could not connect '+title+' input '+name)
        return n

    projection = _projection(config)
    mat.set_editor_property('shading_model', u.MaterialShadingModel.MSM_SUBSURFACE_PROFILE)
    mat.set_editor_property('subsurface_profile', _profile(u, mat))
    local = node('LocalPosition', -2240, 180, included_offsets=u.PositionIncludedOffsets.EXCLUDE_OFFSETS)
    face = custom('Eye frame in mm', projection, 3, -1950, 190, dict(LocalCm=local))
    amount = {key: node('ScalarParameter', -1890, 380+155*i, parameter_name=key,
                        default_value=0., slider_min=0., slider_max=1.)
              for i, key in enumerate(PARAMETERS)}
    folds = custom('Expression folds in mm', _FOLDS, 1, -1450, 640, dict(FaceMM=face, **amount))
    # Broad compression moves the geometry. Pixel normals retain the narrow
    # crests even where the underlying triangles are too large to follow them.
    scale = dist(config['eyeLeftCm'], config['eyeRightCm'])/62.
    offset = product(folds, node('Constant', -1130, 1230, r=scale), -870, 1170)
    wire(product(offset, node('VertexNormalWS', -840, 1400), -375, 1230), 'WORLD_POSITION_OFFSET')
    pigment = product(sample('Albedo', 'COLOR', -350), color, -770, -395)
    if props.get('vertex'):
        pigment = product(pigment, node('VertexColor', -740, -180), -550, -345)
    packed = sample('ORM', 'MASKS', 0)
    inputs = dict(FaceMM=face, FoldMM=folds, UV0=node('TextureCoordinate', -820, 705),
                  Pigment=pigment, Pack=packed, MapN=sample('Normal', 'NORMAL', 350),
                  RoughnessGain=node('Constant', -730, 270, r=props['roughness']),
                  NormalGain=node('Constant', -710, 495, r=props.get('normalScale', 1.)))
    for name, key, y, default, low, high in (
            ('SkinRoughnessOffset', 'roughnessOffset', -890, 0., -.12, .12),
            ('SkinScatterStrength', 'scatterStrength', -690, 1., 0., 1.5)):
        value = float(config.get(key, default))
        if not low <= value <= high:
            raise ValueError(f'{key} must be between {low} and {high}')
        inputs[name] = node('ScalarParameter', -730, y, parameter_name=name,
                            default_value=value, slider_min=low, slider_max=high)
    outputs = [('SkinNormal', 3), ('SkinRoughness', 1), ('SkinSpecular', 1), ('SkinScatter', 1)]
    inputs['Exertion']=node('ScalarParameter',-730,-1090,parameter_name='Exertion',
                            default_value=0.,slider_min=0.,slider_max=1.)
    finish = custom('Regional skin finish', _FINISH, 3, -355, -255, inputs, outputs)
    wire(finish, 'BASE_COLOR', 'return')
    for prop, (pin, _) in zip(('NORMAL', 'ROUGHNESS', 'SPECULAR', 'OPACITY'), outputs):
        wire(finish, prop, pin)
    wire(product(packed, node('Constant', -675, 900, r=props['metallic']), -355, 865, 'B'), 'METALLIC')
