package soul.spieler;

import static org.junit.jupiter.api.Assertions.*;

import java.util.*;
import java.util.concurrent.*;
import net.minecraft.SharedConstants;
import net.minecraft.commands.Commands;
import net.minecraft.server.*;
import net.minecraft.server.packs.repository.*;
import net.minecraft.server.permissions.*;
import net.minecraft.util.context.*;
import net.minecraft.world.item.*;
import net.minecraft.world.item.crafting.*;
import net.minecraft.world.level.*;
import org.junit.jupiter.api.*;

/** Loads the real recipes of the game and lays out every single one the way the mod does it. */
class RezeptTest {
	static RecipeManager all;

	@BeforeAll
	static void up() throws Exception {
		SharedConstants.tryDetectVersion();
		Bootstrap.bootStrap();
		PackRepository packs = ServerPacksSource.createPackRepository(java.nio.file.Files.createTempDirectory("packs"), new net.minecraft.world.level.validation.DirectoryValidator(p -> true));
		packs.reload();
		WorldDataConfiguration cfg = new WorldDataConfiguration(new DataPackConfig(packs.getAvailableIds().stream().filter(i -> !i.matches(".*(improvements|experiments|rebalance)")).toList(), List.of()), net.minecraft.world.flag.FeatureFlags.DEFAULT_FLAGS);
		WorldLoader.InitConfig init = new WorldLoader.InitConfig(new WorldLoader.PackConfig(packs, cfg, false, true), Commands.CommandSelection.DEDICATED, PermissionSet.ALL_PERMISSIONS);
		ExecutorService pool = Executors.newFixedThreadPool(3);
		all = WorldLoader.<String, ReloadableServerResources>load(init, ctx -> new WorldLoader.DataLoadOutput<>("", ctx.datapackDimensions()), (res, managers, regs, c) -> {
			managers.updateComponentsAndStaticRegistryTags();
			return managers;
		}, pool, Runnable::run).get(120, TimeUnit.SECONDS).getRecipeManager();
		pool.shutdown();
	}

	@Test
	void everyRecipeIsLaidOutRight() {
		List<Craft.Recipe> l = Api.every(all.getRecipes(), false, ContextMap.EMPTY);
		assertTrue(l.size() > 1000 && Api.every(all.getRecipes(), true, ContextMap.EMPTY).size() > 50);
		Map<String, List<CraftingRecipe>> real = new HashMap<>();
		for (RecipeHolder<?> h : all.getRecipes()) if (h.value() instanceof CraftingRecipe c && !c.placementInfo().isImpossibleToPlace() && !c.display().isEmpty()) real.computeIfAbsent(Api.id(c.display().get(0).result().resolveForFirstStack(ContextMap.EMPTY).getItem()), k -> new ArrayList<>()).add(c);
		for (Craft.Recipe r : l) {
			int side = r.big() ? 3 : 2;
			ItemStack[] grid = new ItemStack[side * side];
			Arrays.fill(grid, ItemStack.EMPTY);
			for (int i = 0; i < r.spots().length; i++) if (r.spots()[i] >= 0) grid[i / r.wide() * side + i % r.wide()] = new ItemStack(Api.item(r.needs().get(r.spots()[i]).get(0)));
			CraftingInput in = CraftingInput.of(side, side, Arrays.asList(grid));
			assertTrue(real.get(r.makes()).stream().anyMatch(c -> c.matches(in, null)), r.makes());
		}
	}

	@Test
	void plansAreRightAndQuick() {
		List<Craft.Recipe> l = Api.every(all.getRecipes(), false, ContextMap.EMPTY);
		Craft c = new Craft(l);
		assertEquals(Map.of(), c.plan("wooden_pickaxe", 1, Map.of("oak_log", 3)).missing);
		assertEquals(Map.of(), c.plan("torch", 16, Map.of("coal", 4, "oak_planks", 2)).missing);
		assertEquals(Map.of(), c.plan("white_bed", 1, Map.of("white_wool", 3, "oak_log", 1)).missing);
		assertEquals(Map.of("iron_ingot", 3), c.plan("iron_pickaxe", 1, Map.of("stick", 2)).missing);
		assertEquals(Map.of("iron_ingot", 5), c.plan("iron_block", 1, Map.of("iron_ingot", 4)).missing);
		long t = System.nanoTime();
		for (Craft.Recipe r : l) c.plan(r.makes(), 3, Map.of("oak_log", 9, "stick", 4));
		assertTrue(System.nanoTime() - t < 40_000_000_000L, "Der Planer rechnet zu lange");
	}
}
