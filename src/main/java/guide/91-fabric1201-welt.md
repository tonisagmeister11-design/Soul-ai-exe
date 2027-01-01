# Fabric 1.20.1: Wesen, Client-Teil, Erz
für: fabric
version: 1.20.1 (1.18 bis 1.20.4)
wörter: wesen mob entity monster gegner taste hud client anzeige erz weltgenerierung renderer boss ki tier kreatur erzader

```java fabric/Waechter.java
public class Waechter extends Monster {
	public Waechter(EntityType<? extends Waechter> t, Level l) { super(t, l); }
	static AttributeSupplier.Builder werte() { return Monster.createMonsterAttributes().add(Attributes.MAX_HEALTH, 40).add(Attributes.MOVEMENT_SPEED, 0.27).add(Attributes.ATTACK_DAMAGE, 6); }
	@Override protected void registerGoals() {
		goalSelector.addGoal(0, new FloatGoal(this));
		goalSelector.addGoal(2, new MeleeAttackGoal(this, 1, false));
		goalSelector.addGoal(5, new WaterAvoidingRandomStrollGoal(this, 0.8));
		targetSelector.addGoal(1, new HurtByTargetGoal(this));
		targetSelector.addGoal(2, new NearestAttackableTargetGoal<>(this, Player.class, true));
	}
}
```

```java fabric/BeispielClient.java
import net.fabricmc.fabric.api.client.rendering.v1.EntityRendererRegistry;
import org.lwjgl.glfw.GLFW;

public class BeispielClient implements ClientModInitializer { // in fabric.mod.json unter entrypoints.client eintragen
	static final KeyMapping TASTE = KeyBindingHelper.registerKeyBinding(new KeyMapping("key.beispiel.sprung", GLFW.GLFW_KEY_G, "key.categories.beispiel"));
	@Override public void onInitializeClient() {
		MenuScreens.register(ModItems.SCHMELZER_MENU, SchmelzerScreen::new);
		EntityRendererRegistry.register(ModItems.WAECHTER, WaechterRenderer::new);
		ClientTickEvents.END_CLIENT_TICK.register(mc -> { while (TASTE.consumeClick()) { FriendlyByteBuf b = PacketByteBufs.create(); b.writeFloat(1); ClientPlayNetworking.send(Beispiel.SPRUNG, b); } });
		HudRenderCallback.EVENT.register((g, teil) -> { Minecraft mc = Minecraft.getInstance(); if (mc.player != null && !mc.options.hideGui) g.drawString(mc.font, "Y " + mc.player.getBlockY(), 4, 4, 0xFFFFFF); });
	}
	static class WaechterRenderer extends HumanoidMobRenderer<Waechter, HumanoidModel<Waechter>> {
		WaechterRenderer(EntityRendererProvider.Context c) { super(c, new HumanoidModel<>(c.bakeLayer(ModelLayers.ZOMBIE)), 0.5f); }
		@Override public ResourceLocation getTextureLocation(Waechter w) { return Beispiel.id("textures/entity/waechter.png"); }
	}
}
```

Erz: `data/beispiel/worldgen/configured_feature/rubinerz.json` `{"type":"minecraft:ore","config":{"size":6,"discard_chance_on_air_exposure":0,"targets":[{"target":{"predicate_type":"minecraft:tag_match","tag":"minecraft:stone_ore_replaceables"},"state":{"Name":"beispiel:rubinerz"}}]}}` und dazu `placed_feature/rubinerz.json` mit `count`, `in_square`, `height_range`, `biome`.
