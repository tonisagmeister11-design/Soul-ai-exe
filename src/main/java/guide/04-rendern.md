# Wie Minecraft zeichnet: Rendern, Modelle, Texturen, Shader
für: fabric neoforge
wörter: rendern render engine grafik zeichnen bild frame shader opengl vulkan posestack modell textur atlas licht farbe durchsichtig leuchten fps animation
Ein Bild entsteht in dieser Reihenfolge: Himmel, feste Blöcke, Wesen und Block-Entities, durchsichtige Blöcke, Partikel, Wolken und Wetter, Hand, dann HUD und Bildschirm.

**Blöcke der Welt** werden nicht jedes Bild neu berechnet. Je 16er-Würfel baut ein Hintergrund-Thread einmal ein Netz aus allen Modellen und lädt es auf die Grafikkarte. Neu gebaut wird nur nach einer Änderung. Darum: Aussehen, das am `BlockState` hängt, kostet fast nichts. Alles, was sich ständig bewegt, braucht einen eigenen Renderer (Kapitel „Blöcke, die sich bewegen“).

**Welche Ebene**: `solid` (undurchsichtig, am schnellsten), `cutout` (Löcher ganz oder gar nicht, wie Blumen und Glas), `translucent` (halb durchsichtig, wie Wasser, am teuersten, weil sortiert). Heute erkennt das Spiel das an der Textur: hat sie Löcher, ist es cutout, hat sie halbe Deckkraft, translucent. Im Modell lässt es sich mit `"render_type"` bei NeoForge erzwingen.

**Zwei Schritte seit 1.21.9**: Erst `extractRenderState` (liest Welt und Wesen, schreibt nur nötige Werte in ein State-Objekt), dann `submit` (zeichnet nur aus dem State). Im zweiten Schritt nie mehr auf Welt oder Wesen zugreifen, das darf parallel laufen.

**PoseStack** ist ein Stapel von Verschiebungen: `pushPose()`, `translate`, `rotateDegrees(Axis.YP, winkel)`, `scale`, zeichnen, `popPose()`. Jedes push braucht sein pop, sonst verrutscht alles danach. Eine Einheit ist ein Block, in Modellen sind es 16 Pixel. Die Reihenfolge wirkt von hinten nach vorn: erst verschieben, dann drehen heißt um den neuen Punkt drehen.

**Licht** ist eine Zahl `lightCoords` aus Block- und Himmelslicht, im State mitgeliefert. Volles Leuchten: `LightCoordsUtil.FULL_BRIGHT`. `overlayCoords` ist das rote Aufblitzen bei Schaden, normal `OverlayTexture.NO_OVERLAY`.

**Modelle als JSON**: Würfel mit `from` und `to` (0 bis 16), je Seite `uv`, `texture`, optional `cullface` und `tintindex`. Drehen: `"rotation":{"origin":[8,8,8],"axis":"y","angle":22.5}`. Mit Blockbench bauen und als „Java Block/Item“ speichern. Der Blockstate wählt: `variants` für einen Fall je Zustand, `multipart` zum Zusammensetzen (Zäune).

**Texturen** sind PNG mit 16x16, größer geht in Zweierpotenzen. Animiert: Bilder untereinander, daneben `name.png.mcmeta` mit `{"animation":{"frametime":4}}`. Leuchtende Stellen bei Wesen: eigene Ebene mit `RenderTypes.eyes(textur)`.

**Gegenstände** zeichnet die Datei in `assets/<id>/items/`. Sie kann auswählen: `{"model":{"type":"minecraft:condition","property":"minecraft:using_item","on_true":{"type":"minecraft:model","model":"<id>:item/bogen_gespannt"},"on_false":{"type":"minecraft:model","model":"<id>:item/bogen"}}}`, mit `minecraft:range_dispatch` nach Zahlen, mit `minecraft:select` nach Werten.

**Shader**: Dateien in `assets/<id>/shaders/core/` (`.vsh`, `.fsh`), im Code eine `RenderPipeline` mit Shader, Format und Mischung. Effekte über das ganze Bild: `assets/<id>/post_effect/`. Die Grafikkarte wird nur noch über `GpuDevice` und `RenderPipeline` angesprochen, direkte OpenGL-Aufrufe gehen kaputt.

ältere:
- 26.2: drehen mit `mulPose(Axis.YP.rotationDegrees(winkel))`
- 1.21.8: kein State bei Block-Entities, gezeichnet wird direkt mit `MultiBufferSource` und `VertexConsumer`
- 1.21.1: auch Wesen ohne State: `EntityRenderer.render(entity, yaw, partialTick, poseStack, buffer, light)`; Gegenstände nur über `models/item/` mit `overrides`; Ebene mit `ItemBlockRenderTypes` oder Fabrics `BlockRenderLayerMap`
- 1.20.1: HUD und Bildschirm mit `GuiGraphics`
- 1.19.4: HUD und Bildschirm mit `PoseStack` und `GuiComponent.blit`
- 1.16.5: eigene Matrizen statt `org.joml`
- 1.12.2: direkt OpenGL: `GlStateManager.pushMatrix`, `Tessellator`, `BufferBuilder`; Modelle anmelden mit `ModelLoader.setCustomModelResourceLocation`
- 1.7.10: Blöcke mit `IIcon` und `Block.registerBlockIcons`, Sonderformen mit `ISimpleBlockRenderingHandler`, keine JSON-Modelle
