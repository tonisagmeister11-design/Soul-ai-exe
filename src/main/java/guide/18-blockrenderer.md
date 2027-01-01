# Blöcke, die sich bewegen oder etwas anzeigen (Block-Entity-Renderer)
für: fabric neoforge
wörter: blockentityrenderer renderer drehen bewegt schwebt anzeige hologramm sockel vitrine altar animiert gegenstand anzeigen
Nur nötig, wenn ein Modell aus Dateien nicht reicht: drehende Teile, der Gegenstand auf einem Sockel, Text. Der Renderer läuft nur auf dem Client. Damit er die Daten hat, muss die Block-Entity sie schicken: `getUpdateTag` und `getUpdatePacket` überschreiben und nach jeder Änderung `level.sendBlockUpdated(pos, state, state, 3)` rufen (siehe Kapitel Block-Entity).

```java beide/MuehleRenderer.java
public class MuehleRenderer implements BlockEntityRenderer<MuehleEntity, MuehleRenderer.State> {
	/** Nur was zum Zeichnen nötig ist. */
	public static class State extends BlockEntityRenderState {
		final ItemStackRenderState gegenstand = new ItemStackRenderState();
		float winkel;
	}

	private final ItemModelResolver modelle;

	public MuehleRenderer(BlockEntityRendererProvider.Context ctx) { modelle = ctx.itemModelResolver(); }

	@Override public State createRenderState() { return new State(); }

	@Override
	public void extractRenderState(MuehleEntity muehle, State state, float partialTick, Vec3 kamera, ModelFeatureRenderer.CrumblingOverlay risse) {
		BlockEntityRenderer.super.extractRenderState(muehle, state, partialTick, kamera, risse); // Licht und Position
		state.winkel = (muehle.getLevel().getGameTime() % 360 + partialTick) * 3;
		modelle.updateForTopItem(state.gegenstand, muehle.getItem(0), ItemDisplayContext.GROUND, muehle.getLevel(), null, 0);
	}

	@Override
	public void submit(State state, PoseStack pose, SubmitNodeCollector out, CameraRenderState kamera) {
		if (state.gegenstand.isEmpty()) return;
		pose.pushPose();
		pose.translate(0.5, 1.15, 0.5); // Mitte, knapp über dem Block
		pose.rotateDegrees(Axis.YP, state.winkel);
		state.gegenstand.submit(pose, out, state.lightCoords, OverlayTexture.NO_OVERLAY, 0);
		pose.popPose();
	}
}
```

Anmelden im Client-Teil:

```java fabric/BlockRendererClient.java
public class BlockRendererClient {
	@SuppressWarnings("unchecked")
	static void init() {
		BlockEntityRenderers.register((WritableRegistry<BlockEntityRendererProvider<?, ?>>) BuiltInClientRegistries.BLOCK_ENTITY_RENDERER, ModBlockEntities.MUEHLE, MuehleRenderer::new);
	}
}
```

```java neoforge/BlockRendererClient.java
public class BlockRendererClient {
	private static final DependentDeferredRegister.BlockEntityRenderers RENDERER = DependentDeferredRegister.createBlockEntityRenderers(Beispiel.MOD_ID);

	static void init(IEventBus modBus) { RENDERER.registerRenderer(ModBlockEntities.MUEHLE, MuehleRenderer::new); RENDERER.register(modBus); }
}
```

Ragt das Gezeichnete weit über den Block hinaus, `shouldRenderOffScreen` auf `true` setzen, sonst verschwindet es am Bildrand.

ältere:
- 1.21.8: `BlockEntityRenderer.render(entity, partialTick, poseStack, MultiBufferSource, light, overlay)` statt State und submit, Gegenstand mit `ItemRenderer.renderStatic`
- 1.16.5: abstrakte Klasse mit `BlockEntityRenderDispatcher` im Konstruktor
- 1.12.2: `TileEntitySpecialRenderer.render(te, x, y, z, partialTicks, destroyStage, alpha)`, angemeldet mit `ClientRegistry.bindTileEntitySpecialRenderer`
- 1.7.10: `TileEntitySpecialRenderer.renderTileEntityAt`
