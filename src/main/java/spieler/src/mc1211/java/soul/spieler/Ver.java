package soul.spieler;

import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;
import net.minecraft.client.Minecraft;
import net.minecraft.client.gui.screens.recipebook.RecipeCollection;
import net.minecraft.core.component.DataComponents;
import net.minecraft.world.item.ItemStack;
import net.minecraft.world.item.crafting.Ingredient;
import net.minecraft.world.item.crafting.RecipeHolder;
import net.minecraft.world.item.crafting.RecipeType;

/** What changed between 1.20 and 1.21. This file is for 1.21 and 1.21.1. */
final class Ver {
	private Ver() {
	}

	static boolean food(ItemStack s) {
		return s.has(DataComponents.FOOD);
	}

	static void open(Minecraft mc, String world) {
		mc.createWorldOpenFlows().openWorld(world, () -> { });
	}

	static List<Craft.Recipe> recipes(Minecraft mc, RecipeType<?> type) {
		List<Craft.Recipe> out = new ArrayList<>();
		for (RecipeCollection c : mc.player.getRecipeBook().getCollections()) for (RecipeHolder<?> h : c.getRecipes()) {
			var r = h.value();
			if (r.getType() != type || r.isSpecial() || !mc.player.getRecipeBook().contains(h)) continue;
			ItemStack made = r.getResultItem(mc.level.registryAccess());
			List<List<String>> needs = new ArrayList<>();
			for (Ingredient i : r.getIngredients()) if (!i.isEmpty()) needs.add(Arrays.stream(i.getItems()).map(s -> Api.id(s.getItem())).toList());
			if (!made.isEmpty() && !needs.isEmpty()) out.add(new Craft.Recipe(h, Api.id(made.getItem()), made.getCount(), needs, !r.canCraftInDimensions(2, 2)));
		}
		return out;
	}

	static void lay(Minecraft mc, int menu, Object recipe) {
		mc.gameMode.handlePlaceRecipe(menu, (RecipeHolder<?>) recipe, false);
	}
}
