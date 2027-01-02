package soul.spieler;

import com.mojang.blaze3d.platform.InputConstants;
import java.util.ArrayList;
import java.util.Collection;
import java.util.List;
import java.util.stream.Collectors;
import net.minecraft.SharedConstants;
import net.minecraft.client.KeyMapping;
import net.minecraft.client.Minecraft;
import net.minecraft.client.gui.screens.Screen;
import net.minecraft.client.gui.screens.recipebook.RecipeCollection;
import net.minecraft.client.player.LocalPlayer;
import net.minecraft.core.BlockPos;
import net.minecraft.core.Direction;
import net.minecraft.core.component.DataComponents;
import net.minecraft.core.registries.BuiltInRegistries;
import net.minecraft.network.chat.Component;
import net.minecraft.resources.Identifier;
import net.minecraft.server.permissions.Permissions;
import net.minecraft.util.context.ContextMap;
import net.minecraft.world.InteractionHand;
import net.minecraft.world.entity.Entity;
import net.minecraft.world.inventory.ContainerInput;
import net.minecraft.world.item.Item;
import net.minecraft.world.item.ItemStack;
import net.minecraft.world.item.crafting.CraftingRecipe;
import net.minecraft.world.item.crafting.Ingredient;
import net.minecraft.world.item.crafting.RecipeHolder;
import net.minecraft.world.item.crafting.ShapedRecipe;
import net.minecraft.world.item.crafting.SmeltingRecipe;
import net.minecraft.world.item.crafting.display.FurnaceRecipeDisplay;
import net.minecraft.world.item.crafting.display.RecipeDisplayEntry;
import net.minecraft.world.item.crafting.display.RecipeDisplayId;
import net.minecraft.world.item.crafting.display.ShapedCraftingRecipeDisplay;
import net.minecraft.world.item.crafting.display.ShapelessCraftingRecipeDisplay;
import net.minecraft.world.item.crafting.display.SlotDisplayContext;
import net.minecraft.world.level.block.Block;
import net.minecraft.world.level.block.state.BlockState;
import net.minecraft.world.phys.EntityHitResult;
import net.minecraft.world.phys.Vec3;

/** Everything that is called differently in other versions of Minecraft. This file is for 26.x. */
final class Api {
	private Api() {
	}

	static String version() {
		return SharedConstants.getCurrentVersion().name();
	}

	static Screen screen(Minecraft mc) {
		return Ver.screen(mc);
	}

	static void screen(Minecraft mc, Screen s) {
		Ver.screen(mc, s);
	}

	static int slot(LocalPlayer p) {
		return p.getInventory().getSelectedSlot();
	}

	static void slot(LocalPlayer p, int i) {
		p.getInventory().setSelectedSlot(i);
	}

	static void swap(Minecraft mc, int menu, int slot, int hotbar) {
		mc.gameMode.handleContainerInput(menu, slot, hotbar, ContainerInput.SWAP, mc.player);
	}

	static void shift(Minecraft mc, int menu, int slot) {
		mc.gameMode.handleContainerInput(menu, slot, 0, ContainerInput.QUICK_MOVE, mc.player);
	}

	static void drop(Minecraft mc, int menu, int slot, boolean all) {
		mc.gameMode.handleContainerInput(menu, slot, all ? 1 : 0, ContainerInput.THROW, mc.player);
	}

	/** Left click on a place: takes what is there, or puts down what is held. */
	static void pick(Minecraft mc, int menu, int slot) {
		mc.gameMode.handleContainerInput(menu, slot, 0, ContainerInput.PICKUP, mc.player);
	}

	/** Right click on a place: puts down one piece of what is held. */
	static void one(Minecraft mc, int menu, int slot) {
		mc.gameMode.handleContainerInput(menu, slot, 1, ContainerInput.PICKUP, mc.player);
	}

	/** May the player give commands such as /setblock? */
	static boolean commands(Minecraft mc) {
		return mc.player.permissions().hasPermission(Permissions.COMMANDS_GAMEMASTER);
	}

	/** The name of the thing one carries to put down this block: torch for wall_torch. */
	static String carried(String block) {
		return BuiltInRegistries.BLOCK.getOptional(Identifier.withDefaultNamespace(block)).map(b -> id(b.asItem())).orElse("air");
	}

	static void swing(LocalPlayer p) {
		Ver.swing(p);
	}

	static void interact(Minecraft mc, Entity e) {
		mc.gameMode.interact(mc.player, e, new EntityHitResult(e, e.getBoundingBox().getCenter()), InteractionHand.MAIN_HAND);
	}

	static void overlay(LocalPlayer p, String text) {
		p.sendOverlayMessage(Component.literal(text));
	}

	static boolean pressed(Minecraft mc, KeyMapping k) {
		InputConstants.Key key = InputConstants.getKey(k.saveString());
		return key.getValue() > 31 && k.saveString().startsWith("key.keyboard.") && Ver.down(mc, key.getValue());
	}

	static int bottom(Minecraft mc) {
		return mc.level.getMinY();
	}

	static boolean solid(Minecraft mc, BlockState s) {
		return s.isSolidRender();
	}

	static Direction nearest(Vec3 d) {
		return Direction.getApproximateNearest(d.x, d.y, d.z);
	}

	static long time(Minecraft mc) {
		return mc.level.getOverworldClockTime() % 24000;
	}

	static boolean food(ItemStack s) {
		return s.has(DataComponents.FOOD);
	}

	static String biome(Minecraft mc, BlockPos p) {
		return mc.level.getBiome(p).unwrapKey().map(k -> k.identifier().getPath()).orElse("");
	}

	static String dimension(Minecraft mc) {
		return mc.level.dimension().identifier().getPath();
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
		return BuiltInRegistries.ITEM.getOptional(Identifier.withDefaultNamespace(id)).orElse(null);
	}

	static void open(Minecraft mc, String world) {
		mc.createWorldOpenFlows().openWorld(world, () -> { });
	}

	/** All crafting recipes: the ones the player knows, and in an own world also the others. */
	static List<Craft.Recipe> crafting(Minecraft mc) {
		List<Craft.Recipe> out = new ArrayList<>();
		var ctx = SlotDisplayContext.fromLevel(mc.level);
		for (RecipeCollection c : mc.player.getRecipeBook().getCollections()) for (RecipeDisplayEntry e : c.getRecipes()) {
			boolean big;
			if (e.display() instanceof ShapedCraftingRecipeDisplay s) big = s.width() > 2 || s.height() > 2;
			else if (e.display() instanceof ShapelessCraftingRecipeDisplay s) big = s.ingredients().size() > 4;
			else continue;
			add(out, e, ctx, big);
		}
		return mc.getSingleplayerServer() == null ? out : Craft.Recipe.join(out, every(mc.getSingleplayerServer().getRecipeManager().getRecipes(), false, ctx));
	}

	/** The recipes of the game itself, for the crafting table or for the furnace. */
	static List<Craft.Recipe> every(Collection<RecipeHolder<?>> all, boolean oven, ContextMap ctx) {
		List<Craft.Recipe> out = new ArrayList<>();
		for (RecipeHolder<?> h : all) {
			var r = h.value();
			if (!(oven ? r instanceof SmeltingRecipe : r instanceof CraftingRecipe) || r.placementInfo().isImpossibleToPlace() || r.display().isEmpty()) continue;
			ItemStack made = r.display().get(0).result().resolveForFirstStack(ctx);
			List<List<String>> needs = new ArrayList<>();
			for (Ingredient i : r.placementInfo().ingredients()) needs.add(i.items().map(x -> id(x.value())).collect(Collectors.toList()));
			if (made.isEmpty() || needs.isEmpty()) continue;
			boolean big = r instanceof ShapedRecipe s ? s.getWidth() > 2 || s.getHeight() > 2 : needs.size() > 4;
			out.add(new Craft.Recipe(null, id(made.getItem()), made.getCount(), needs, big, r instanceof ShapedRecipe s ? s.getWidth() : big ? 3 : 2, r.placementInfo().slotsToIngredientIndex().toIntArray()));
		}
		return out;
	}

	/** All furnace recipes, as above. */
	static List<Craft.Recipe> smelting(Minecraft mc) {
		List<Craft.Recipe> out = new ArrayList<>();
		var ctx = SlotDisplayContext.fromLevel(mc.level);
		for (RecipeCollection c : mc.player.getRecipeBook().getCollections()) for (RecipeDisplayEntry e : c.getRecipes()) if (e.display() instanceof FurnaceRecipeDisplay) add(out, e, ctx, false);
		return mc.getSingleplayerServer() == null ? out : Craft.Recipe.join(out, every(mc.getSingleplayerServer().getRecipeManager().getRecipes(), true, ctx));
	}

	private static void add(List<Craft.Recipe> out, RecipeDisplayEntry e, ContextMap ctx, boolean big) {
		List<ItemStack> made = e.resultItems(ctx);
		if (made.isEmpty() || e.craftingRequirements().isEmpty()) return;
		List<List<String>> needs = new ArrayList<>();
		for (Ingredient i : e.craftingRequirements().get()) needs.add(i.items().map(h -> id(h.value())).collect(Collectors.toList()));
		out.add(new Craft.Recipe(e.id(), id(made.get(0).getItem()), made.get(0).getCount(), needs, big));
	}

	static void lay(Minecraft mc, int menu, Object recipe) {
		mc.gameMode.handlePlaceRecipe(menu, (RecipeDisplayId) recipe, false);
	}
}
