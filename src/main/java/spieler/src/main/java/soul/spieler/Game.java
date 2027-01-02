package soul.spieler;

import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashMap;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.function.Predicate;
import net.minecraft.client.KeyMapping;
import net.minecraft.client.Minecraft;
import net.minecraft.client.Options;
import net.minecraft.client.player.LocalPlayer;
import net.minecraft.core.BlockPos;
import net.minecraft.core.Direction;
import net.minecraft.core.registries.BuiltInRegistries;
import net.minecraft.tags.BlockTags;
import net.minecraft.tags.FluidTags;
import net.minecraft.world.InteractionHand;
import net.minecraft.world.entity.Entity;
import net.minecraft.world.entity.LivingEntity;
import net.minecraft.world.entity.item.ItemEntity;
import net.minecraft.world.entity.monster.Enemy;
import net.minecraft.world.entity.player.Player;
import net.minecraft.world.inventory.Slot;
import net.minecraft.world.item.Item;
import net.minecraft.world.item.ItemStack;
import net.minecraft.world.level.ClipContext;
import net.minecraft.world.level.block.Block;
import net.minecraft.world.level.block.state.BlockState;
import net.minecraft.world.level.block.state.properties.Property;
import net.minecraft.world.phys.BlockHitResult;
import net.minecraft.world.phys.HitResult;
import net.minecraft.world.phys.Vec3;
import net.minecraft.world.phys.shapes.VoxelShape;

/** Hands, feet and eyes of the player. Everything here is called by a job and takes as many ticks as it needs. */
final class Game {
	static final class Trouble extends RuntimeException {
		Trouble(String why) {
			super(why, null, false, false);
		}
	}

	static final double REACH = 4.3;
	private static final Set<String> HURTS = Set.of("fire", "soul_fire", "magma_block", "cactus", "campfire", "soul_campfire", "sweet_berry_bush", "wither_rose", "powder_snow", "cobweb", "nether_portal", "end_portal", "end_gateway", "pointed_dripstone", "lava_cauldron");
	private static final Set<String> GROUND = Set.of("stone", "granite", "diorite", "andesite", "deepslate", "tuff", "calcite", "dripstone_block", "dirt", "coarse_dirt", "rooted_dirt", "grass_block", "podzol", "mycelium", "mud", "clay", "sand", "red_sand", "suspicious_sand", "gravel", "sandstone", "red_sandstone", "snow", "snow_block", "netherrack", "basalt", "blackstone", "soul_sand", "soul_soil", "end_stone", "terracotta", "moss_block", "crimson_nylium", "warped_nylium", "infested_stone", "dirt_path", "short_grass", "grass", "tall_grass", "fern", "large_fern", "dead_bush", "cinnabar", "sulfur");
	static final List<String> JUNK = List.of("dirt", "cobblestone", "netherrack", "cobbled_deepslate", "stone", "granite", "diorite", "andesite", "tuff", "sand", "gravel", "blackstone", "end_stone");

	final Minecraft mc = Minecraft.getInstance();
	final Turn turn;
	/** Blocks Soul has put down as a help: they may be dug away again, and are at the end of a building job. */
	final Set<BlockPos> own = new HashSet<>();
	/** What belongs to the building: no way leads through it. */
	final Set<BlockPos> keep = new HashSet<>();

	Game(Turn turn) {
		this.turn = turn;
	}

	LocalPlayer me() {
		if (mc.player == null || mc.level == null) throw new Trouble("Es ist gerade keine Welt offen.");
		if (!mc.player.isAlive()) throw new Trouble("Die Figur ist gestorben. Mit respawn geht es am Startpunkt weiter, die Sachen liegen dort, wo sie gestorben ist.");
		return mc.player;
	}

	Options keys() {
		return mc.options;
	}

	/** Holds a key down or lets it go. Who has sneaking set to switch on and off has a key that changes with every press. */
	static void press(KeyMapping k, boolean down) {
		if (k.isDown() == down) return;
		k.setDown(down);
		if (k.isDown() != down) k.setDown(true);
	}

	void free() {
		for (var k : List.of(keys().keyUp, keys().keyDown, keys().keyLeft, keys().keyRight, keys().keyJump, keys().keyShift, keys().keySprint, keys().keyUse)) press(k, false);
	}

	// ---- what is there

	BlockState at(BlockPos p) {
		return mc.level.getBlockState(p);
	}

	String id(BlockPos p) {
		return Api.id(at(p).getBlock());
	}

	boolean creative() {
		return me().getAbilities().instabuild;
	}

	/** Feet of the player as a place on the grid. Half a block up counts as the place above. */
	int[] feet() {
		LocalPlayer p = me();
		return new int[] {(int) Math.floor(p.getX()), (int) Math.floor(p.getY() + 0.5), (int) Math.floor(p.getZ())};
	}

	static boolean door(String id) {
		return id.endsWith("_door") && !id.equals("iron_door") || id.endsWith("_fence_gate");
	}

	static boolean natural(String id) {
		return GROUND.contains(id) || id.endsWith("_leaves") || id.endsWith("_ore") || id.endsWith("_terracotta") && !id.contains("glazed");
	}

	/** A view of the world for one path search. Remembers what it has already looked at. */
	final class Land implements Grid {
		private final Map<Long, Integer> seen = new HashMap<>();
		private final BlockPos.MutableBlockPos pos = new BlockPos.MutableBlockPos();
		private final int spare = junk();

		@Override
		public int kind(int x, int y, int z) {
			return seen.computeIfAbsent(BlockPos.asLong(x, y, z), k -> look(x, y, z));
		}

		private int look(int x, int y, int z) {
			pos.set(x, y, z);
			if (!mc.level.hasChunkAt(pos)) return UNKNOWN;
			BlockState s = mc.level.getBlockState(pos);
			if (s.isAir()) return y < Api.bottom(mc) ? DANGER : AIR;
			String id = Api.id(s.getBlock());
			if (HURTS.contains(id) || s.getFluidState().is(FluidTags.LAVA)) return DANGER;
			if (door(id)) return DOOR;
			if (s.is(BlockTags.CLIMBABLE)) return CLIMB;
			VoxelShape c = s.getCollisionShape(mc.level, pos);
			if (c.isEmpty()) return s.getFluidState().is(FluidTags.WATER) ? WATER : AIR;
			double top = c.max(Direction.Axis.Y);
			return top > 1.01 ? HIGH : top < 0.5 ? s.getFluidState().is(FluidTags.WATER) ? WATER : AIR : SOLID;
		}

		@Override
		public double dig(int x, int y, int z) {
			BlockPos p = new BlockPos(x, y, z);
			BlockState s = at(p);
			if (keep.contains(p) || s.getDestroySpeed(mc.level, p) < 0 || !natural(Api.id(s.getBlock())) && !own.contains(p)) return -1;
			for (Direction d : Direction.values()) if (d != Direction.DOWN && !at(p.relative(d)).getFluidState().isEmpty()) return -1;
			return creative() ? 6 : ticks(s, p);
		}

		@Override
		public int spare() {
			return spare;
		}
	}

	double ticks(BlockState s, BlockPos p) {
		float hard = s.getDestroySpeed(mc.level, p);
		if (hard <= 0) return 1;
		ItemStack best = tool(s);
		boolean right = !s.requiresCorrectToolForDrops() || best.isCorrectToolForDrops(s);
		return Math.ceil(hard * (right ? 30 : 100) / Math.max(1, best.getDestroySpeed(s)));
	}

	/** The fastest thing in the pockets for this block. */
	ItemStack tool(BlockState s) {
		ItemStack best = ItemStack.EMPTY;
		double most = 1;
		for (int i = 0; i < 36; i++) {
			ItemStack t = me().getInventory().getItem(i);
			if (t.isEmpty() || t.getMaxDamage() > 0 && t.getMaxDamage() - t.getDamageValue() < 3) continue;
			double v = t.getDestroySpeed(s) + (t.isCorrectToolForDrops(s) && s.requiresCorrectToolForDrops() ? 100 : 0);
			if (v > most + 0.01) {
				most = v;
				best = t;
			}
		}
		return best;
	}

	Map<String, Integer> pockets() {
		Map<String, Integer> m = new LinkedHashMap<>();
		var inv = me().getInventory();
		for (int i = 0; i < inv.getContainerSize(); i++) {
			ItemStack s = inv.getItem(i);
			if (!s.isEmpty()) m.merge(Api.id(s.getItem()), s.getCount(), Integer::sum);
		}
		return m;
	}

	int have(Predicate<String> what) {
		int n = 0;
		for (var e : pockets().entrySet()) if (what.test(e.getKey())) n += e.getValue();
		return n;
	}

	int junk() {
		return creative() ? 64 : have(JUNK::contains);
	}

	/** Blocks of these kinds, the nearest first. Only ones that can be seen from somewhere: no looking through the ground. */
	List<BlockPos> near(Predicate<String> what, int radius, boolean hidden) {
		BlockPos c = me().blockPosition();
		List<BlockPos> out = new ArrayList<>();
		Map<Block, Boolean> known = new HashMap<>();
		BlockPos.MutableBlockPos p = new BlockPos.MutableBlockPos();
		int low = Math.max(Api.bottom(mc), c.getY() - Math.min(radius, 40)), high = c.getY() + Math.min(radius, 40);
		for (int x = c.getX() - radius; x <= c.getX() + radius; x++) {
			for (int z = c.getZ() - radius; z <= c.getZ() + radius; z++) {
				if (!mc.level.hasChunkAt(p.set(x, c.getY(), z))) continue;
				for (int y = low; y <= high; y++) {
					BlockState s = mc.level.getBlockState(p.set(x, y, z));
					if (s.isAir() || !known.computeIfAbsent(s.getBlock(), b -> what.test(Api.id(b)))) continue;
					if (hidden || open(p)) out.add(p.immutable());
				}
			}
			turn.breathe();
		}
		Vec3 from = me().getEyePosition();
		out.sort(Comparator.comparingDouble(b -> Vec3.atCenterOf(b).distanceToSqr(from)));
		return out;
	}

	boolean open(BlockPos p) {
		for (Direction d : Direction.values()) {
			BlockState n = at(p.relative(d));
			if (!Api.solid(mc, n)) return true;
		}
		return false;
	}

	/** Can this block be seen from there? */
	boolean sees(Vec3 eye, BlockPos p) {
		VoxelShape s = at(p).getShape(mc.level, p);
		Vec3 mid = s.isEmpty() ? Vec3.atCenterOf(p) : s.bounds().getCenter().add(p.getX(), p.getY(), p.getZ());
		if (hits(eye, mid, p)) return true;
		for (Direction d : Direction.values()) if (hits(eye, Vec3.atCenterOf(p).add(d.getStepX() * 0.45, d.getStepY() * 0.45, d.getStepZ() * 0.45), p)) return true;
		return false;
	}

	private boolean hits(Vec3 eye, Vec3 to, BlockPos p) {
		BlockHitResult r = mc.level.clip(new ClipContext(eye, to, ClipContext.Block.OUTLINE, ClipContext.Fluid.NONE, me()));
		return r.getType() == HitResult.Type.MISS || r.getBlockPos().equals(p);
	}

	// ---- moving

	void look(Vec3 to) {
		LocalPlayer p = me();
		Vec3 d = to.subtract(p.getEyePosition());
		look((float) Math.toDegrees(Math.atan2(-d.x, d.z)), (float) -Math.toDegrees(Math.atan2(d.y, Math.hypot(d.x, d.z))));
	}

	void look(float yaw, float pitch) {
		me().setYRot(yaw);
		me().setXRot(Math.max(-90, Math.min(90, pitch)));
	}

	void wait(int ticks) {
		for (int i = 0; i < ticks; i++) turn.next();
	}

	/** Goes there. Looks for a new way when something gets in between. */
	boolean walk(Way.Goal goal, boolean dig) {
		int poor = 0;
		double last = Double.MAX_VALUE;
		for (int i = 0; i < 60 && poor < 4; i++) {
			int[] f = feet();
			if (goal.done(f[0], f[1], f[2])) return true;
			Way.Result r = Way.find(new Land(), f[0], f[1], f[2], goal, dig, i == 0 || poor == 0 ? 40000 : 90000, turn::breathe);
			if (r.steps.isEmpty()) {
				if (r.complete) return true;
				poor++;
				wait(10);
				continue;
			}
			boolean through = follow(r.steps);
			f = feet();
			if (goal.done(f[0], f[1], f[2])) return true;
			double rest = goal.guess(f[0], f[1], f[2]);
			if (rest > last - 1.5 || !through) poor++;
			else poor = 0;
			last = Math.min(last, rest);
		}
		return false;
	}

	private boolean follow(List<Way.Step> steps) {
		try {
			for (int i = 0; i < steps.size(); i++) {
				if (!step(steps.get(i), i + 1 < steps.size() ? steps.get(i + 1) : null)) return false;
				Fight.ifNeeded(this);
			}
			return true;
		} finally {
			free();
		}
	}

	private boolean step(Way.Step s, Way.Step then) {
		for (int[] d : s.dig) {
			BlockPos p = new BlockPos(d[0], d[1], d[2]);
			still();
			for (int i = 0; i < 12 && !at(p).getCollisionShape(mc.level, p).isEmpty(); i++) { // gravel falls down after
				if (!dig(p)) return false;
				wait(at(p.above()).getBlock() instanceof net.minecraft.world.level.block.FallingBlock ? 8 : 1);
			}
		}
		int[] f = feet();
		if (s.put != null) {
			BlockPos p = new BlockPos(s.put[0], s.put[1], s.put[2]);
			if (s.up && s.x == f[0] && s.z == f[2]) return pillar(p);
			still();
			if (at(p).canBeReplaced() && !put(p, JUNK::contains, null)) return false;
			own.add(p);
		}
		for (int y = 0; y < 2; y++) {
			BlockPos p = new BlockPos(s.x, s.y + y, s.z);
			if (door(id(p)) && !at(p).getCollisionShape(mc.level, p).isEmpty() && "false".equals(value(at(p), "open"))) use(p);
		}
		boolean flat = !s.up && s.dig.isEmpty() && then != null && !then.up && then.dig.isEmpty() && then.put == null && then.y == s.y && me().getFoodData().getFoodLevel() > 6;
		for (int n = 0; n < 70; n++) {
			LocalPlayer p = me();
			double dx = s.x + 0.5 - p.getX(), dz = s.z + 0.5 - p.getZ(), far = Math.hypot(dx, dz);
			int y = (int) Math.floor(p.getY() + 0.5);
			boolean wet = p.isInWater(), climbs = p.onClimbable(), close = far < (then == null || then.put != null || !then.dig.isEmpty() ? 0.2 : 0.42);
			if (close && (y == s.y && (p.onGround() || wet || climbs) || wet && Math.abs(p.getY() - s.y) < 0.9)) {
				press(keys().keyJump, false);
				return true;
			}
			if (p.isInLava()) throw new Trouble("Die Figur steht in Lava!");
			if (p.getY() < s.y - 4.5 && !wet) return false;
			if (far > 0.05) look((float) Math.toDegrees(Math.atan2(-dx, dz)), 15);
			press(keys().keyUp, far > 0.12);
			press(keys().keySprint, flat && !wet);
			press(keys().keyJump, wet && p.getY() < s.y + 0.3 || climbs && p.getY() < s.y || s.up && p.onGround() && p.getY() < s.y - 0.55 && (far < 1.15 || p.horizontalCollision) || n > 25 && n % 12 == 0 && p.horizontalCollision && p.onGround());
			press(keys().keyShift, (wet || climbs) && p.getY() > s.y + 0.6 && far < 0.5);
			turn.next();
		}
		return false;
	}

	void still() {
		free();
		for (int i = 0; i < 12 && me().getDeltaMovement().horizontalDistance() > 0.02; i++) turn.next();
	}

	/** Jumps and puts a block under the feet. */
	private boolean pillar(BlockPos p) {
		if (!hold(JUNK::contains)) return false;
		double x = p.getX() + 0.5, z = p.getZ() + 0.5;
		for (int i = 0; i < 30 && Math.hypot(x - me().getX(), z - me().getZ()) > 0.22; i++) {
			look((float) Math.toDegrees(Math.atan2(me().getX() - x, z - me().getZ())), 60);
			press(keys().keyUp, true);
			press(keys().keyShift, true);
			turn.next();
		}
		still();
		for (int i = 0; i < 20 && !me().onGround(); i++) turn.next();
		double from = me().getY();
		look(me().getYRot(), 90);
		press(keys().keyJump, true);
		for (int i = 0; i < 12 && me().getY() < from + 1.05; i++) turn.next();
		press(keys().keyJump, false);
		if (me().getY() < from + 1) return false;
		click(p.below(), Direction.UP, 0.5);
		own.add(p);
		for (int i = 0; i < 20 && !me().onGround(); i++) turn.next();
		return !at(p).canBeReplaced();
	}

	/** Goes to a place from which the block can be seen and reached. */
	boolean approach(BlockPos p, boolean dig) {
		Vec3 mid = Vec3.atCenterOf(p);
		return walk(new Way.Goal() {
			@Override
			public boolean done(int x, int y, int z) {
				if (x == p.getX() && z == p.getZ() && (y == p.getY() || y + 1 == p.getY())) return false;
				Vec3 eye = new Vec3(x + 0.5, y + 1.62, z + 0.5);
				return eye.distanceTo(mid) < REACH && sees(eye, p);
			}

			@Override
			public double guess(int x, int y, int z) {
				return Math.max(0, Way.far(x - p.getX(), y + 1.6 - p.getY(), z - p.getZ()) - 4);
			}
		}, dig);
	}

	// ---- hands

	/** Takes something matching into the hand. */
	boolean hold(Predicate<String> what) {
		var inv = me().getInventory();
		if (what.test(Api.id(inv.getItem(Api.slot(me())).getItem()))) return true;
		for (int i = 0; i < 36; i++) if (!inv.getItem(i).isEmpty() && what.test(Api.id(inv.getItem(i).getItem()))) return take(i);
		return false;
	}

	boolean take(int i) {
		if (i < 9) {
			turn.run(() -> Api.slot(me(), i));
			turn.next();
			return true;
		}
		if (me().containerMenu != me().inventoryMenu) closeMenu();
		int to = Api.slot(me());
		for (int k = 0; k < 9; k++) if (me().getInventory().getItem(k).isEmpty()) {
			to = k;
			break;
		}
		if (!me().getInventory().getItem(to).isEmpty() && me().getInventory().getItem(to).getMaxDamage() > 0) for (int k = 0; k < 9; k++) if (me().getInventory().getItem(k).getMaxDamage() == 0) {
			to = k;
			break;
		}
		int slot = to;
		turn.run(() -> {
			Api.swap(mc, 0, i, slot);
			Api.slot(me(), slot);
		});
		wait(2);
		return true;
	}

	/** In creative mode everything is there. */
	boolean fetch(String id) {
		if (!creative() || have(id::equals) > 0) return have(id::equals) > 0;
		Item item = Api.item(id);
		if (item == null) return false;
		int k = Api.slot(me());
		turn.run(() -> {
			ItemStack s = new ItemStack(item, 64 > item.getDefaultInstance().getMaxStackSize() ? item.getDefaultInstance().getMaxStackSize() : 64);
			me().getInventory().setItem(k, s);
			mc.gameMode.handleCreativeModeItemAdd(s, 36 + k);
		});
		wait(2);
		return true;
	}

	Direction side(BlockPos p) {
		Vec3 eye = me().getEyePosition();
		BlockHitResult r = mc.level.clip(new ClipContext(eye, Vec3.atCenterOf(p), ClipContext.Block.OUTLINE, ClipContext.Fluid.NONE, me()));
		if (r.getType() == HitResult.Type.BLOCK && r.getBlockPos().equals(p)) return r.getDirection();
		Vec3 d = eye.subtract(Vec3.atCenterOf(p));
		return Api.nearest(d);
	}

	/** Digs one block away. False if it does not work. */
	boolean dig(BlockPos p) {
		BlockState s = at(p);
		if (s.isAir()) return true;
		if (s.getDestroySpeed(mc.level, p) < 0 && !creative()) return false;
		ItemStack best = tool(s);
		if (!best.isEmpty() && !creative()) for (int i = 0; i < 36; i++) if (me().getInventory().getItem(i) == best) {
			if (i != Api.slot(me())) take(i);
			break;
		}
		look(Vec3.atCenterOf(p));
		turn.next();
		Direction side = side(p);
		int most = (int) ticks(s, p) * (me().onGround() ? 1 : 5) + 60;
		turn.run(() -> mc.gameMode.startDestroyBlock(p, side));
		for (int i = 0; i < most; i++) {
			if (at(p).getBlock() != s.getBlock()) {
				own.remove(p);
				return true;
			}
			look(Vec3.atCenterOf(p));
			turn.run(() -> {
				mc.gameMode.continueDestroyBlock(p, side);
				Api.swing(me());
			});
			turn.next();
		}
		turn.run(() -> mc.gameMode.stopDestroyBlock());
		return at(p).getBlock() != s.getBlock();
	}

	void click(BlockPos p, Direction d, double height) {
		Vec3 hit = Vec3.atCenterOf(p).add(d.getStepX() * 0.5, d.getStepY() * 0.5 + (d.getAxis() == Direction.Axis.Y ? 0 : height - 0.5), d.getStepZ() * 0.5);
		turn.run(() -> {
			mc.gameMode.useItemOn(me(), InteractionHand.MAIN_HAND, new BlockHitResult(hit, d, p, false));
			Api.swing(me());
		});
		turn.next();
	}

	/** Right click on a block, as with a door, a lever or a chest. */
	void use(BlockPos p) {
		press(keys().keyShift, false);
		look(Vec3.atCenterOf(p));
		turn.next();
		click(p, side(p), 0.5);
		wait(2);
	}

	static String value(BlockState s, String name) {
		for (Property<?> q : s.getProperties()) if (q.getName().equals(name)) return named(s, q);
		return null;
	}

	private static <T extends Comparable<T>> String named(BlockState s, Property<T> q) {
		return q.getName(s.getValue(q));
	}

	/** Puts a block down at a free place. The properties say how it should stand: facing, half, axis. */
	boolean put(BlockPos p, Predicate<String> what, Map<String, String> how) {
		if (creative() && have(what) == 0) fetch(what.test("dirt") ? "dirt" : first(what));
		if (!hold(what)) return false;
		Map<String, String> h = how == null ? Map.of() : how;
		String facing = h.get("facing"), axis = h.get("axis"), held = Api.id(me().getMainHandItem().getItem());
		boolean top = "top".equals(h.get("half")) || "top".equals(h.get("type"));
		Direction on = null;
		List<Direction> tries = new ArrayList<>(List.of(Direction.DOWN, Direction.NORTH, Direction.SOUTH, Direction.EAST, Direction.WEST, Direction.UP));
		if (top) tries.add(0, tries.remove(5));
		Direction wish = facing == null ? null : Direction.byName(facing);
		if (wish != null && (held.endsWith("torch") || held.equals("ladder") || held.endsWith("_sign") || held.endsWith("_button") || held.equals("lever"))) tries.add(0, wish.getOpposite());
		if (axis != null) tries.sort(Comparator.comparing(d -> !d.getAxis().getName().equals(axis)));
		for (Direction d : tries) {
			BlockPos n = p.relative(d);
			if (!at(n).canBeReplaced() && !at(n).getShape(mc.level, n).isEmpty()) {
				on = d;
				break;
			}
		}
		if (on == null) return false;
		BlockPos n = p.relative(on);
		boolean opens = at(n).getMenuProvider(mc.level, n) != null || door(id(n)) || id(n).endsWith("_trapdoor") || id(n).endsWith("_bed") || id(n).endsWith("_button") || id(n).equals("lever") || id(n).equals("crafting_table");
		press(keys().keyShift, opens);
		look(Vec3.atCenterOf(n).add(on.getOpposite().getStepX() * 0.5, on.getOpposite().getStepY() * 0.5, on.getOpposite().getStepZ() * 0.5));
		if (wish != null && wish.getAxis() != Direction.Axis.Y) {
			boolean same = held.endsWith("_stairs") || held.endsWith("_door") || held.endsWith("_bed") || held.endsWith("_fence_gate") || held.endsWith("campfire");
			look((same ? wish : wish.getOpposite()).toYRot(), me().getXRot());
		}
		wait(2);
		click(n, on.getOpposite(), top ? 0.9 : 0.3);
		for (int i = 0; i < 6 && at(p).canBeReplaced(); i++) turn.next();
		press(keys().keyShift, false);
		return !at(p).canBeReplaced();
	}

	private static String first(Predicate<String> what) {
		return BuiltInRegistries.ITEM.stream().map(Api::id).filter(what).findFirst().orElse("");
	}

	// ---- chests, tables, furnaces

	boolean openMenu(BlockPos p) {
		use(p);
		for (int i = 0; i < 30 && me().containerMenu == me().inventoryMenu; i++) turn.next();
		wait(3);
		return me().containerMenu != me().inventoryMenu;
	}

	void closeMenu() {
		turn.run(() -> me().closeContainer());
		turn.next();
	}

	boolean mine(Slot s) {
		return s.container == me().getInventory();
	}

	/** Moves things between the pockets and what is open. Whole stacks, as with shift and click. */
	int move(Predicate<String> what, int count, boolean in) {
		int n = 0;
		for (Slot s : List.copyOf(me().containerMenu.slots)) {
			if (n >= count) break;
			if (mine(s) != in || s.getItem().isEmpty() || !what.test(Api.id(s.getItem().getItem()))) continue;
			int had = s.getItem().getCount(), i = s.index;
			turn.run(() -> Api.shift(mc, me().containerMenu.containerId, i));
			wait(2);
			n += had - (s.getItem().isEmpty() ? 0 : s.getItem().getCount());
		}
		return n;
	}

	// ---- others

	List<Entity> around(Predicate<Entity> what, double radius) {
		List<Entity> out = new ArrayList<>();
		for (Entity e : mc.level.entitiesForRendering()) if (e != me() && e.isAlive() && e.distanceTo(me()) <= radius && what.test(e)) out.add(e);
		out.sort(Comparator.comparingDouble(e -> e.distanceTo(me())));
		return out;
	}

	static boolean bad(Entity e) {
		return e instanceof Enemy && e instanceof LivingEntity;
	}

	static boolean person(Entity e) {
		return e instanceof Player;
	}

	/** Picks up what lies around. */
	int collect(double radius) {
		int before = have(s -> true), miss = 0;
		for (int i = 0; i < 24 && miss < 3; i++) {
			List<Entity> l = around(e -> e instanceof ItemEntity && e.getY() > me().getY() - 6, radius);
			if (l.isEmpty()) break;
			Entity e = l.get(Math.min(miss, l.size() - 1));
			BlockPos b = BlockPos.containing(e.getX(), e.getY() + 0.3, e.getZ());
			if (!walk(Way.at(b.getX(), b.getY(), b.getZ(), 1.2), true)) miss++;
			else {
				look(e.position());
				press(keys().keyUp, true);
				for (int k = 0; k < 14 && e.isAlive(); k++) turn.next();
				free();
				if (e.isAlive()) miss++;
			}
		}
		return have(s -> true) - before;
	}
}
