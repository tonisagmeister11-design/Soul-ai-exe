package soul.spieler;

import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;
import net.minecraft.client.Minecraft;
import net.minecraft.core.component.DataComponents;
import net.minecraft.world.item.ItemStack;
import net.minecraft.world.item.crafting.Ingredient;
import net.minecraft.world.item.crafting.RecipeHolder;
import net.minecraft.world.item.crafting.RecipeType;
import net.minecraft.world.item.crafting.ShapedRecipe;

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

	/** Here the game tells every player all recipes; the ones that are not in the book yet are laid out by hand. */
	static List<Craft.Recipe> recipes(Minecraft mc, RecipeType<?> type) {
		List<Craft.Recipe> out = new ArrayList<>();
		for (RecipeHolder<?> h : mc.level.getRecipeManager().getRecipes()) {
			var r = h.value();
			if (r.getType() != type || r.isSpecial()) continue;
			ItemStack made = r.getResultItem(mc.level.registryAccess());
			List<List<String>> needs = new ArrayList<>();
			int[] spots = new int[r.getIngredients().size()];
			for (int i = 0; i < spots.length; i++) {
				Ingredient g = r.getIngredients().get(i);
				spots[i] = g.isEmpty() ? -1 : needs.size();
				if (!g.isEmpty()) needs.add(Arrays.stream(g.getItems()).map(s -> Api.id(s.getItem())).toList());
			}
			boolean big = !r.canCraftInDimensions(2, 2);
			if (!made.isEmpty() && !needs.isEmpty()) out.add(new Craft.Recipe(mc.player.getRecipeBook().contains(h) ? h : null, Api.id(made.getItem()), made.getCount(), needs, big, r instanceof ShapedRecipe s ? s.getWidth() : big ? 3 : 2, spots));
		}
		return out;
	}

	static void lay(Minecraft mc, int menu, Object recipe) {
		mc.gameMode.handlePlaceRecipe(menu, (RecipeHolder<?>) recipe, false);
	}
}
