# Aussehen von Wesen: Renderer, Modell, Animation
für: fabric neoforge
wörter: renderer modell model textur animation wesen aussehen layer modelpart blockbench skin renderstate cube
Seit 1.21.2 läuft Rendern in zwei Schritten: `extractRenderState` kopiert alles Nötige aus dem Wesen in ein `RenderState`-Objekt, gezeichnet wird nur noch daraus. Im Modell hat man also keinen Zugriff auf das Wesen selbst.

Maße im Modell: 16 Einheiten = 1 Block, die y-Achse zeigt nach unten, der Boden liegt bei y = 24. `texOffs(u, v)` ist die linke obere Ecke des aufgeklappten Quaders im Bild: Breite 2·(Tiefe+Breite), Höhe Tiefe+Höhe.

```java beide/WaechterState.java
public class WaechterState extends LivingEntityRenderState {
	public boolean wuetend;
}
```

```java beide/WaechterModel.java
public class WaechterModel extends EntityModel<WaechterState> {
	public static final ModelLayerLocation EBENE = new ModelLayerLocation(Beispiel.id("waechter"), "main");
	private final ModelPart kopf, rechts, links, armR, armL;

	public WaechterModel(ModelPart root) {
		super(root);
		kopf = root.getChild("kopf"); rechts = root.getChild("bein_r"); links = root.getChild("bein_l"); armR = root.getChild("arm_r"); armL = root.getChild("arm_l");
	}

	public static LayerDefinition bauen() {
		MeshDefinition mesh = new MeshDefinition();
		PartDefinition root = mesh.getRoot();
		root.addOrReplaceChild("kopf", CubeListBuilder.create().texOffs(0, 0).addBox(-4, -8, -4, 8, 8, 8), PartPose.offset(0, 0, 0)); // Ecke x,y,z, dann Größe; offset ist der Drehpunkt
		root.addOrReplaceChild("rumpf", CubeListBuilder.create().texOffs(0, 16).addBox(-5, 0, -3, 10, 12, 6), PartPose.offset(0, 0, 0));
		root.addOrReplaceChild("arm_r", CubeListBuilder.create().texOffs(32, 0).addBox(-4, -2, -2, 4, 14, 4), PartPose.offset(-5, 2, 0));
		root.addOrReplaceChild("arm_l", CubeListBuilder.create().texOffs(32, 0).mirror().addBox(0, -2, -2, 4, 14, 4), PartPose.offset(5, 2, 0));
		root.addOrReplaceChild("bein_r", CubeListBuilder.create().texOffs(32, 18).addBox(-2, 0, -2, 4, 12, 4), PartPose.offset(-2.5F, 12, 0));
		root.addOrReplaceChild("bein_l", CubeListBuilder.create().texOffs(32, 18).mirror().addBox(-2, 0, -2, 4, 12, 4), PartPose.offset(2.5F, 12, 0));
		return LayerDefinition.create(mesh, 64, 64); // Größe der Textur
	}

	@Override
	public void setupAnim(WaechterState state) {
		super.setupAnim(state); // stellt alle Teile zurück
		kopf.yRot = state.yRot * Mth.DEG_TO_RAD;
		kopf.xRot = state.xRot * Mth.DEG_TO_RAD;
		float schwung = Mth.cos(state.walkAnimationPos * 0.6662F) * 1.2F * state.walkAnimationSpeed;
		rechts.xRot = schwung; links.xRot = -schwung;
		armR.xRot = state.wuetend ? -2.5F : -schwung; armL.xRot = state.wuetend ? -2.5F : schwung;
	}
}
```

```java beide/WaechterRenderer.java
public class WaechterRenderer extends MobRenderer<Waechter, WaechterState, WaechterModel> {
	private static final Identifier TEXTUR = Beispiel.id("textures/entity/waechter.png");

	public WaechterRenderer(EntityRendererProvider.Context ctx) { super(ctx, new WaechterModel(ctx.bakeLayer(WaechterModel.EBENE)), 0.5F); } // Schattenradius

	@Override public WaechterState createRenderState() { return new WaechterState(); }
	@Override public void extractRenderState(Waechter wesen, WaechterState state, float teil) { super.extractRenderState(wesen, state, teil); state.wuetend = wesen.wuetend(); }
	@Override public Identifier getTextureLocation(WaechterState state) { return TEXTUR; }
}
```

```java fabric/WesenClient.java
public class WesenClient {
	static void init() {
		ModelLayerRegistry.registerModelLayer(WaechterModel.EBENE, WaechterModel::bauen);
		EntityRenderers.register(BuiltInClientRegistries.ENTITY_RENDERER, ModEntities.WAECHTER, WaechterRenderer::new);
		EntityRenderers.register(BuiltInClientRegistries.ENTITY_RENDERER, ModEntities.EISKUGEL, ThrownItemRenderer::new); // zeigt den Gegenstand selbst
	}
}
```

```java neoforge/WesenClient.java
public class WesenClient {
	private static final DependentDeferredRegister.EntityRenderers RENDERER = DependentDeferredRegister.createEntityRenderers(Beispiel.MOD_ID);

	static void init(IEventBus modBus) {
		RENDERER.registerRenderer(ModEntities.WAECHTER, WaechterRenderer::new);
		RENDERER.registerRenderer(ModEntities.EISKUGEL, ThrownItemRenderer<EisKugel>::new); // zeigt den Gegenstand selbst
		RENDERER.register(modBus);
		modBus.addListener((EntityRenderersEvent.RegisterLayerDefinitions e) -> e.registerLayerDefinition(WaechterModel.EBENE, WaechterModel::bauen));
	}
}
```

Feste Bewegungen (Tanzen, Zubeißen) beschreibt man als `AnimationDefinition.Builder.withLength(sekunden)` mit `KeyframeAnimations.degreeVec`, startet sie im Wesen über `AnimationState.start(tickCount)` und spielt sie im Modell mit `definition.bake(root).apply(state.animation, state.ageInTicks)` ab. Blockbench exportiert Modelle und Animationen in genau dieser Form („Modded Entity“, Mojang-Namen).

ältere:
- 1.21.11: `EntityRendererRegistry` der Fabric API statt `EntityRenderers`, `EntityModelLayerRegistry` statt `ModelLayerRegistry`
- 1.21.1: kein `RenderState`; `EntityModel.setupAnim(Entity, float, float, float, float, float)` und `MobRenderer` mit nur zwei Typen
- 1.16.5: kein `LayerDefinition`; Teile werden im Konstruktor mit `ModelPart.addBox` gebaut
- 1.12.2: `ModelBase`, `ModelRenderer.addBox`, `ModelRenderer.setRotationPoint`, `RenderLiving`, angemeldet über `RenderingRegistry`
