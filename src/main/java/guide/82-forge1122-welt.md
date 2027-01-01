# Forge 1.12.2: Wesen, Erze, Befehle, Ereignisse
für: forge
version: 1.12.2 (1.9 bis 1.12.2)
wörter: wesen mob entity monster erz ore weltgenerierung befehl command event ereignis beute tick config einstellung spawnen gegner boss ki tier kreatur erzader

```java forge/Waechter.java
public class Waechter extends EntityMob {
	public static final ResourceLocation BEUTE = LootTableList.register(new ResourceLocation(Beispiel.MOD_ID, "entities/waechter")); // assets/beispiel/loot_tables/entities/waechter.json

	public Waechter(World w) { super(w); setSize(0.6f, 1.95f); }

	@Override protected void applyEntityAttributes() {
		super.applyEntityAttributes();
		getEntityAttribute(SharedMonsterAttributes.MAX_HEALTH).setBaseValue(40);
		getEntityAttribute(SharedMonsterAttributes.MOVEMENT_SPEED).setBaseValue(0.27);
		getEntityAttribute(SharedMonsterAttributes.ATTACK_DAMAGE).setBaseValue(6);
	}
	@Override protected void initEntityAI() {
		tasks.addTask(0, new EntityAISwimming(this));
		tasks.addTask(2, new EntityAIAttackMelee(this, 1, false));
		tasks.addTask(5, new EntityAIWanderAvoidWater(this, 0.8));
		tasks.addTask(6, new EntityAIWatchClosest(this, EntityPlayer.class, 8));
		targetTasks.addTask(1, new EntityAIHurtByTarget(this, true));
		targetTasks.addTask(2, new EntityAINearestAttackableTarget<>(this, EntityPlayer.class, true));
	}
	@Override protected ResourceLocation getLootTable() { return BEUTE; }
}
```

```java forge/WaechterRenderer.java
@SideOnly(Side.CLIENT)
public class WaechterRenderer extends RenderLiving<Waechter> {
	private static final ResourceLocation BILD = new ResourceLocation(Beispiel.MOD_ID, "textures/entity/waechter.png");
	public WaechterRenderer(RenderManager m) { super(m, new ModelZombie(), 0.5f); }
	@Override protected ResourceLocation getEntityTexture(Waechter w) { return BILD; }
}
```
Natürlich erscheinen lassen: `EntityRegistry.addSpawn(Waechter.class, 20, 1, 3, EnumCreatureType.MONSTER, Biomes.PLAINS, Biomes.DESERT)` in `init`.

```java forge/Erze.java
public class Erze implements IWorldGenerator {
	private final WorldGenerator rubin = new WorldGenMinable(ModItems.RUBINBLOCK.getDefaultState(), 5);

	@Override public void generate(Random r, int cx, int cz, World w, IChunkGenerator g, IChunkProvider p) {
		if (w.provider.getDimension() != 0) return; // 0 Oberwelt, -1 Nether, 1 Ende
		for (int i = 0; i < 4; i++) rubin.generate(w, r, new BlockPos(cx * 16 + 8 + r.nextInt(16), 4 + r.nextInt(28), cz * 16 + 8 + r.nextInt(16))); // + 8 gegen nachladende Nachbar-Chunks
	}
}
```

```java forge/HeilBefehl.java
import java.util.Collections;

public class HeilBefehl extends CommandBase {
	@Override public String getName() { return "heilen"; }
	@Override public String getUsage(ICommandSender s) { return "/heilen [Spieler]"; }
	@Override public int getRequiredPermissionLevel() { return 2; }
	@Override public void execute(MinecraftServer server, ICommandSender s, String[] a) throws CommandException {
		EntityPlayerMP p = a.length > 0 ? getPlayer(server, s, a[0]) : getCommandSenderAsPlayer(s);
		p.setHealth(p.getMaxHealth());
		s.sendMessage(new TextComponentString(p.getName() + " ist geheilt"));
	}
	@Override public List<String> getTabCompletions(MinecraftServer server, ICommandSender s, String[] a, BlockPos ziel) { return a.length == 1 ? getListOfStringsMatchingLastWord(a, server.getOnlinePlayerNames()) : Collections.emptyList(); }
}
```

```java forge/Ereignisse.java
@Mod.EventBusSubscriber(modid = Beispiel.MOD_ID)
public class Ereignisse {
	@SubscribeEvent public static void schaden(LivingHurtEvent e) { if (e.getSource() == DamageSource.FALL && e.getEntityLiving() instanceof EntityPlayer) e.setAmount(e.getAmount() / 2); }
	@SubscribeEvent public static void abgebaut(BlockEvent.BreakEvent e) { if (e.getState().getBlock() == Blocks.MOB_SPAWNER) e.setExpToDrop(100); }
	@SubscribeEvent public static void tick(TickEvent.PlayerTickEvent e) { if (e.phase == TickEvent.Phase.END && !e.player.world.isRemote && e.player.ticksExisted % 100 == 0 && e.player.getHeldItemMainhand().getItem() == ModItems.RUBIN) e.player.heal(1); }
}
```

```java forge/Einstellungen.java
@Config(modid = Beispiel.MOD_ID)
public class Einstellungen {
	@Config.Comment("Wie viele Rubine ein Erz ergibt") @Config.RangeInt(min = 1, max = 8) public static int ertrag = 2;
	@Config.Name("Funken") public static boolean funken = true;
}
```
Eigene Werte an Spielern speichern: `player.getEntityData()` (überlebt den Tod nur im Unterordner `EntityPlayer.PERSISTED_NBT_TAG`) oder eine Capability über `AttachCapabilitiesEvent<Entity>`. An der Welt: `WorldSavedData`.
