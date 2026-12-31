# The AI-reference loop: let an image model show what "real" looks like

Image models know what a live-action film still of your scene would look like. Use them as an art director, not as a
renderer:

1. Render 4–5 key frames of the current build (wide, chase, hero low angle, hero backlit, finale) at the delivery
   aspect (21:9).
2. Make them reachable by the model service. Most services import only **public HTTPS URLs**; direct uploads from a
   sandbox are often blocked by its network. A static folder on your own site works (`/lab/<slug>/refs/`).
3. Run image-to-image with two different models (e.g. Seedream and GPT Image), one prompt per frame:
   *"Turn Image 1 (a real-time 3D render) into a real photograph: an ultra-photorealistic live-action film still … Keep
   exactly the same composition, camera position, horizon line and placement of every element … Replace the CG look with
   real materials, real atmosphere and real optics … Shot on ARRI Alexa 65 with anamorphic lenses, Kodak Vision3 500T,
   fine organic film grain … No text, no people. Aspect ratio 21:9."*
   Describe the frame's content in the prompt; give the aspect as a ratio. Some models refuse some frames — move on.
4. Stack render | model A | model B and **list the differences**, then implement them in the scene. On *Last Autumn on
   Earth* this produced the whole v3.7 round:
   - one sepia over everything → warm light, cool shadows, blue-grey sky, deeper blacks;
   - pale cardboard mountains → rocky ranges with aerial perspective and snow on the peaks;
   - cut-out clouds → lit tops, dark grey-blue bellies, merged masses;
   - floating vehicle → a crisp cast shadow;
   - clean metal → rust bleeds from rivets and seams;
   - empty plain → scrub bushes everywhere.
5. Use the same models for **design choices** (several versions of a character or vehicle as stills, the client picks
   one, you match it in geometry).
