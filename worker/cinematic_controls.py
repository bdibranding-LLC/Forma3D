"""Drive a BP_CinematicHead instance in the Unreal 5.7 editor from pose values."""
import math
from cinematic_skin import weights


class Face:
    def __init__(self, actor, assets):
        import unreal as u
        self.mesh = actor.get_component_by_class(u.SkeletalMeshComponent)
        self.mesh.set_forced_lod(1)
        self.mesh.set_animation_mode(u.AnimationMode.ANIMATION_SINGLE_NODE)
        self.mesh.set_update_animation_in_editor(True)
        self.mesh.set_editor_property('visibility_based_anim_tick_option',
                                      u.VisibilityBasedAnimTickOption.ALWAYS_TICK_POSE_AND_REFRESH_BONES)
        self.channels = list(assets['morphs'])
        self.slots = {}
        self.grooms = {}
        for spec in assets['materials'].values():
            if spec['textured'] or spec['name'].startswith(('Forma3D Left ', 'Forma3D Right ')):
                slot = spec['slot']
                mid = self.mesh.create_dynamic_material_instance(slot, self.mesh.get_material(slot))
                if not mid:
                    raise RuntimeError('Unable to instantiate material '+spec['name'])
                self.slots[spec['name']] = mid
                if spec['textured']:
                    self.skin = mid
        for item in actor.get_components_by_class(u.GroomComponent):
            grooming = item.get_editor_property('groom_asset')
            key, = [k for k in ('hair','facial') if k in assets and assets[k]['groom']==grooming.get_path_name()]
            if 'binding' in assets[key]:
                assert item.get_editor_property('binding_asset').get_path_name()==assets[key]['binding']
            assert item.get_material(0).get_path_name()==assets[key]['material']
            assert sum(g.get_editor_property('num_curves') for g in grooming.get_editor_property('hair_groups_info'))==assets[key]['roots']
            if hasattr(item,'set_forced_lod'):
                item.set_forced_lod(0)
            self.grooms[key] = item
        assert self.grooms.keys()=={k for k in ('hair','facial') if k in assets}

    def apply(self, pose, wrinkles=1., facial=True, optics=1., exertion=0.):
        """Apply absolute controls. Gaze and brow are signed. Other values run from 0 to 1."""
        if not set(pose).issubset({c for c in self.channels if not c.endswith('Neg')}):
            raise ValueError('Unknown expression')
        if not all(math.isfinite(x) for x in [*pose.values(),wrinkles,optics,exertion]):
            raise ValueError('Nonfinite expression')
        # The 5.7 editor can reuse the previous skin-cache buffer if *all*
        # weights drop to zero in a single tick. Retain a subpixel brow
        # contribution (under 0.005 mm) to force a fresh neutral evaluation.
        neutral = not any(abs(value)>.0001 for value in pose.values())
        for name in self.channels:
            value = -pose.get(name[:-3],0.) if name.endswith('Neg') else pose.get(name,0.)
            if neutral and name=='browLeft':
                value=.001
            self.mesh.set_morph_target(name,max(-.6 if name.startswith('brow') else 0.,min(1.,value)),False)
        self.skin.set_scalar_parameter_value('Exertion',max(0.,min(1.,exertion)))
        applied = {}
        for name,value in weights(pose).items():
            self.skin.set_scalar_parameter_value(name,value*wrinkles)
            current = self.skin.get_scalar_parameter_value(name)
            if abs(current-value*wrinkles)>.0001:
                raise RuntimeError('Wrinkle material parameter missing '+name)
            applied[name] = current
        for name,mid in self.slots.items():
            if name.endswith((' iris',' pupil',' eye')):
                mid.set_scalar_parameter_value('Gaze offset X',2.65*max(-1.,min(1.,pose.get('gazeX',0.))))
                mid.set_scalar_parameter_value('Gaze offset Y',1.4*max(-1.,min(1.,pose.get('gazeY',0.))))
                if name.endswith((' iris',' pupil')):
                    mid.set_scalar_parameter_value('Refraction strength',optics)
            if name.endswith((' eye',' iris',' pupil',' lid margins')):
                mid.set_scalar_parameter_value('Tear volume',optics)
                if name.endswith(' lid margins'):
                    side = name.split()[-3]
                    mid.set_scalar_parameter_value('Lid closure',max(0.,min(1.,pose.get('blink'+side,0.))))
        if 'facial' in self.grooms:
            self.grooms['facial'].set_visibility(facial,True)
        self.refresh()
        return applied

    def refresh(self):
        self.mesh.override_animation_data(None,False,False,0.,1.)
