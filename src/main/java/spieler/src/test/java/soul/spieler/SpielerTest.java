package soul.spieler;

import static org.junit.jupiter.api.Assertions.*;

import java.util.ArrayList;
import java.util.Arrays;
import java.util.Collection;
import java.util.Collections;
import java.util.HashSet;
import java.util.List;
import java.util.Set;
import net.minecraft.SharedConstants;
import net.minecraft.server.Bootstrap;
import net.minecraft.world.level.block.Blocks;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.Test;

/** Checks the mod against the real classes of the game, without starting it. */
class SpielerTest {
	@BeforeAll
	static void up() {
		SharedConstants.tryDetectVersion();
		Bootstrap.bootStrap();
	}

	private static long hooks(String name) throws Exception {
		return Arrays.stream(Class.forName(name, false, SpielerTest.class.getClassLoader()).getDeclaredMethods()).filter(m -> m.getName().contains("soul$")).count();
	}

	@Test
	void hooksAreInTheGame() throws Exception {
		assertEquals(2, hooks("net.minecraft.client.Minecraft"));
		assertTrue(hooks("net.minecraft.client.gui.components.ChatComponent") >= 1);
	}

	@Test
	void namesAreUnderstood() {
		for (String s : List.of("oak_log", "minecraft:oak_log", "Oak Log")) assertEquals(Set.of("oak_log"), Names.items(s));
		assertTrue(Names.items("Holz").contains("birch_log"));
		assertEquals(Set.of("stone_pickaxe"), Names.items("stone_pickaxe;1"));
		assertEquals(Set.of("cobblestone"), Names.items("3x cobblestone"));
		assertTrue(Names.dug("coal") && Names.dug("oak_log") && !Names.dug("stick"));
		assertTrue(Names.items("wooden_planks").contains("oak_planks"));
		assertTrue(Names.items("Bretter").contains("birch_planks"));
		assertEquals(Set.of("diamond_ore", "deepslate_diamond_ore"), new HashSet<>(Names.sources("diamonds")));
		assertTrue(Names.sources("Kohle").contains("coal_ore"));
		assertTrue(Names.sources("cobblestone").contains("stone"));
		assertTrue(assertThrows(Game.Trouble.class, () -> Names.items("oak_wodd")).getMessage().contains("oak_wood"));
		assertThrows(Game.Trouble.class, () -> Names.sources("stick"));
		assertEquals("torch", Api.carried("wall_torch"));
		assertEquals("redstone", Api.carried("redstone_wire"));
		assertEquals("false", Game.value(Blocks.OAK_DOOR.defaultBlockState(), "open"));
	}

	/** Names that no version of the game knows would mean a slip of the pen. Newer blocks are missing in older games. */
	@Test
	void listsAreUpToDate() throws Exception {
		Names.items("stone");
		Set<?> blocks = (Set<?>) field(Names.class, "blocks");
		Set<Object> gone = new HashSet<>();
		for (Object l : List.of(field(Game.class, "GROUND"), field(Game.class, "HURTS"), field(Jobs.class, "PLAIN"), Game.JUNK)) gone.addAll((Collection<?>) l);
		gone.removeAll(blocks);
		gone.removeAll(Set.of("grass", "short_grass", "sulfur", "cinnabar", "wildflowers", "bush", "leaf_litter"));
		assertEquals(Set.of(), gone);
	}

	private static Object field(Class<?> c, String n) throws Exception {
		var f = c.getDeclaredField(n);
		f.setAccessible(true);
		return f.get(null);
	}

	/** Game and job take turns, and a job that is stopped ends at once. */
	@Test
	void gameAndJobTakeTurns() {
		Turn t = new Turn();
		List<String> log = Collections.synchronizedList(new ArrayList<>());
		Thread game = Thread.currentThread();
		t.start(() -> {
			try {
				log.add("a");
				t.next();
				log.add("b " + t.on(() -> Thread.currentThread() == game));
				assertThrows(IllegalStateException.class, () -> t.on(() -> {
					throw new Exception("x");
				}));
				while (true) t.next();
			} catch (Turn.Stopped e) {
				log.add(e.getMessage());
			}
		});
		log.add("1");
		t.tick();
		log.add("2");
		t.tick();
		log.add("3");
		for (int i = 0; i < 1000; i++) t.tick();
		t.stop("genug");
		t.tick();
		assertFalse(t.busy());
		t.tick();
		assertEquals(List.of("1", "a", "2", "b true", "3", "genug"), log);
	}
}
