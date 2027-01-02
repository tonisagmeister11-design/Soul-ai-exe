package soul.spieler;

import com.mojang.blaze3d.platform.InputConstants;
import java.util.List;
import net.minecraft.SharedConstants;
import net.minecraft.client.KeyMapping;
import net.minecraft.client.Minecraft;
import net.minecraft.client.gui.screens.Screen;
import net.minecraft.client.player.LocalPlayer;
import net.minecraft.core.BlockPos;
import net.minecraft.core.Direction;
import net.minecraft.core.registries.BuiltInRegistries;
import net.minecraft.network.chat.Component;
import net.minecraft.resources.ResourceLocation;
import net.minecraft.world.InteractionHand;
import net.minecraft.world.entity.Entity;
import net.minecraft.world.inventory.ClickType;
import net.minecraft.world.item.Item;
import net.minecraft.world.item.ItemStack;
import net.minecraft.world.item.crafting.RecipeType;
import net.minecraft.world.level.block.Block;
import net.minecraft.world.level.block.state.BlockState;
import net.minecraft.world.phys.Vec3;

/** Everything that is called differently in other versions of Minecraft. This file is for 1.20 and 1.21.1, where the names have to be translated when building. */
final class Api {
	private Api() {
	}

	static String version() {
		return SharedConstants.getCurrentVersion().getName();
	}

	static Screen screen(Minecraft mc) {
		return mc.screen;
	}

	static void screen(Minecraft mc, Screen s) {
		mc.setScreen(s);
	}

	static int slot(LocalPlayer p) {
		return p.getInventory().selected;
	}

	static void slot(LocalPlayer p, int i) {
		p.getInventory().selected = i;
	}

	static void swap(Minecraft mc, int menu, int slot, int hotbar) {
		mc.gameMode.handleInventoryMouseClick(menu, slot, hotbar, ClickType.SWAP, mc.player);
	}

	static void shift(Minecraft mc, int menu, int slot) {
		mc.gameMode.handleInventoryMouseClick(menu, slot, 0, ClickType.QUICK_MOVE, mc.player);
	}

	static void drop(Minecraft mc, int menu, int slot, boolean all) {
		mc.gameMode.handleInventoryMouseClick(menu, slot, all ? 1 : 0, ClickType.THROW, mc.player);
	}

	/** Left click on a place: takes what is there, or puts down what is held. */
	static void pick(Minecraft mc, int menu, int slot) {
		mc.gameMode.handleInventoryMouseClick(menu, slot, 0, ClickType.PICKUP, mc.player);
	}

	/** Right click on a place: puts down one piece of what is held. */
	static void one(Minecraft mc, int menu, int slot) {
		mc.gameMode.handleInventoryMouseClick(menu, slot, 1, ClickType.PICKUP, mc.player);
	}

	/** May the player give commands such as /setblock? */
	static boolean commands(Minecraft mc) {
		return mc.player.hasPermissions(2);
	}

	/** The name of the thing one carries to put down this block: torch for wall_torch. */
	static String carried(String block) {
		return BuiltInRegistries.BLOCK.getOptional(ResourceLocation.tryBuild("minecraft", block)).map(b -> id(b.asItem())).orElse("air");
	}

	static void swing(LocalPlayer p) {
		p.swing(InteractionHand.MAIN_HAND);
	}

	static void interact(Minecraft mc, Entity e) {
		mc.gameMode.interact(mc.player, e, InteractionHand.MAIN_HAND);
	}

	static void overlay(LocalPlayer p, String text) {
		p.displayClientMessage(Component.literal(text), true);
	}

	static boolean pressed(Minecraft mc, KeyMapping k) {
		InputConstants.Key key = InputConstants.getKey(k.saveString());
		return key.getValue() > 31 && k.saveString().startsWith("key.keyboard.") && InputConstants.isKeyDown(mc.getWindow().getWindow(), key.getValue());
	}

	static int bottom(Minecraft mc) {
		return mc.level.getMinBuildHeight();
	}

	static boolean solid(Minecraft mc, BlockState s) {
		return s.isSolidRender(mc.level, BlockPos.ZERO);
	}

	static Direction nearest(Vec3 d) {
		return Direction.getNearest(d.x, d.y, d.z);
	}

	static long time(Minecraft mc) {
		return mc.level.getDayTime() % 24000;
	}

	static boolean food(ItemStack s) {
		return Ver.food(s);
	}

	static String biome(Minecraft mc, BlockPos p) {
		return mc.level.getBiome(p).unwrapKey().map(k -> k.location().getPath()).orElse("");
	}

	static String dimension(Minecraft mc) {
		return mc.level.dimension().location().getPath();
	}

	static String id(Item i) {
		return BuiltInRegistries.ITEM.getKey(i).getPath();
	}

	static String id(Block b) {
		return BuiltInRegistries.BLOCK.getKey(b).getPath();
	}

	static String id(Entity e) {
		return BuiltInRegistries.ENTITY_TYPE.getKey(e.getType()).getPath();
	}

	static Item item(String id) {
		return BuiltInRegistries.ITEM.getOptional(ResourceLocation.tryBuild("minecraft", id)).orElse(null);
	}

	static void open(Minecraft mc, String world) {
		Ver.open(mc, world);
	}

	/** All crafting recipes. */
	static List<Craft.Recipe> crafting(Minecraft mc) {
		return Ver.recipes(mc, RecipeType.CRAFTING);
	}

	/** All furnace recipes. */
	static List<Craft.Recipe> smelting(Minecraft mc) {
		return Ver.recipes(mc, RecipeType.SMELTING);
	}

	static void lay(Minecraft mc, int menu, Object recipe) {
		Ver.lay(mc, menu, recipe);
	}
}
