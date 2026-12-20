# Local video fixtures

These three clips stay outside Git. The editor can use your own clips with the [optional tracking models](../THIRD_PARTY_NOTICES.md#optional-local-tracking-models). The [automated motion check](../docs/native-tests.md#check-video-to-animation) requires the exact fixtures below.

`Speech-and-expressions.mp4` is a five-second Forma3D render with a synthesized voice saying “Hello, Forma. Look at me smile.” Select **Video to animation** and turn off **Body movement** and **Finger tracking**. Leave **Facial expressions**, **Lip sync**, **Tongue motion** and **Audio assist** enabled. In Scene mode, use **Face close-up** and the timeline speaker button to compare the lip closures, blinks and smile with the clip. Audio is available during this preview session only.

`Expressions-and-fingers.mp4` is a silent close-up rendered with Forma3D's local face and hand controls. Select **Video to animation**, uncheck **Body movement**, and keep **Facial expressions** and **Finger tracking** enabled. The character blinks, smiles, opens their mouth and curls the fingers of their left hand. The right hand stays outside the frame.

`Arm-raise.mp4` is a short, silent clip rendered from Forma3D's local body. It shows one character raising and lowering their left arm. In **Scene mode**, select a character, choose **Video to animation**, and open the clip. After generating, scrub to the middle of the take and check that the character's left hand rises above the shoulder. Choose **Remove animation** to restore the original pose.

# Scout

Scout is an original static robot made from simple 3D shapes for testing Forma3D. The GLB has embedded materials, no external textures and no rig. It uses metres, Y up and a forward direction of +Z.

Import `Scout.glb` under **Body & outfit → Body**. Set Y rotation to 18° to match the [editor preview](Scout.png).

The original Scout model and preview are covered by the [MIT License](../LICENSE). Copyright © 2026 bdibranding LLC. The bdibranding symbol, third-party materials and local video fixtures are excluded.
