package soul.spieler;

import java.util.List;
import net.minecraft.world.entity.Entity;
import net.minecraft.world.entity.LivingEntity;

/** Defending oneself and eating, so that the figure survives a longer job. */
final class Fight {
	private static final List<String> SWORDS = List.of("netherite_sword", "diamond_sword", "netherite_axe", "diamond_axe", "iron_sword", "iron_axe", "copper_sword", "stone_sword", "stone_axe", "golden_sword", "wooden_sword", "wooden_axe");
	private static final List<String> BAD_FOOD = List.of("rotten_flesh", "spider_eye", "pufferfish", "poisonous_potato", "chicken", "suspicious_stew", "chorus_fruit", "golden_apple", "enchanted_golden_apple");
	private static boolean inside;

	private Fight() {
	}

	static void ifNeeded(Game g) {
		if (inside || g.creative()) return;
		inside = true;
		try {
			List<Entity> l = g.around(e -> Game.bad(e) && !calm(Api.id(e)) && g.sees(g.me().getEyePosition(), e.blockPosition()), 4.5);
			if (!l.isEmpty()) kill(g, l.get(0), 200);
			if (g.me().getFoodData().getFoodLevel() <= 14 || g.me().getHealth() < 10 && g.me().getFoodData().needsFood()) eat(g);
		} finally {
			inside = false;
		}
	}

	private static boolean calm(String id) {
		return id.equals("enderman") || id.equals("zombified_piglin") || id.equals("piglin");
	}

	static boolean kill(Game g, Entity e, int most) {
		for (String s : SWORDS) if (g.have(s::equals) > 0) {
			g.hold(s::equals);
			break;
		}
		boolean was = inside;
		inside = true;
		try {
			for (int i = 0; i < most && e.isAlive(); i++) {
				if (e.distanceTo(g.me()) > 3.1) {
					int x = (int) Math.floor(e.getX()), y = (int) Math.floor(e.getY() + 0.5), z = (int) Math.floor(e.getZ());
					if (e.distanceTo(g.me()) > 48 || !g.walk(Way.at(x, y, z, 2.6), false)) return false;
					i += 5;
				}
				g.look(e.getBoundingBox().getCenter());
				if (e.distanceTo(g.me()) < 3.2 && g.me().getAttackStrengthScale(0.5f) > 0.95f) g.turn.run(() -> {
					g.mc.gameMode.attack(g.me(), e);
					Api.swing(g.me());
				});
				Game.press(g.keys().keyUp, e.distanceTo(g.me()) > 2.4);
				g.turn.next();
			}
		} finally {
			inside = was;
			g.free();
		}
		return !e.isAlive() || e instanceof LivingEntity l && l.getHealth() <= 0;
	}

	/** Eats something. Says what, or null. */
	static String eat(Game g) {
		var inv = g.me().getInventory();
		for (int i = 0; i < 36; i++) {
			if (inv.getItem(i).isEmpty() || !Api.food(inv.getItem(i)) || BAD_FOOD.contains(Api.id(inv.getItem(i).getItem()))) continue;
			String id = Api.id(inv.getItem(i).getItem());
			int level = g.me().getFoodData().getFoodLevel();
			g.still();
			g.take(i);
			g.look(g.me().getYRot(), -80);
			g.turn.next();
			Game.press(g.keys().keyUse, true);
			g.turn.run(() -> g.mc.gameMode.useItem(g.me(), net.minecraft.world.InteractionHand.MAIN_HAND));
			for (int k = 0; k < 45 && g.me().getFoodData().getFoodLevel() == level; k++) g.turn.next();
			Game.press(g.keys().keyUse, false);
			g.turn.next();
			return g.me().getFoodData().getFoodLevel() > level ? id : null;
		}
		return null;
	}
}
