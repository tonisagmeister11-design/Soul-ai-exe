# Forge 1.7.10: Wesen, Erze, Ereignisse, Befehle
für: forge
version: 1.7.10 (1.7 bis 1.7.10)
wörter: wesen mob entity monster gegner erz weltgenerierung ereignis event befehl command renderer proxy boss ki tier kreatur erzader

```java forge/Waechter.java
public class Waechter extends EntityMob {
	public Waechter(World w) {
		super(w); setSize(0.6f, 1.8f);
		tasks.addTask(0, new EntityAISwimming(this));
		tasks.addTask(2, new EntityAIAttackOnCollide(this, EntityPlayer.class, 1, false));
		tasks.addTask(5, new EntityAIWander(this, 0.8));
		targetTasks.addTask(1, new EntityAIHurtByTarget(this, true));
		targetTasks.addTask(2, new EntityAINearestAttackableTarget(this, EntityPlayer.class, 0, true));
	}
	@Override protected boolean isAIEnabled() { return true; } // ohne das wirken die Aufgaben oben nicht
	@Override protected void applyEntityAttributes() {
		super.applyEntityAttributes();
		getEntityAttribute(SharedMonsterAttributes.maxHealth).setBaseValue(40);
		getEntityAttribute(SharedMonsterAttributes.movementSpeed).setBaseValue(0.27);
		getEntityAttribute(SharedMonsterAttributes.attackDamage).setBaseValue(6);
	}
	@Override protected Item getDropItem() { return Beispiel.rubin; }
}
```

```java forge/CommonProxy.java
public class CommonProxy { public void init() {} }
```

```java forge/ClientProxy.java
public class ClientProxy extends CommonProxy {
	@Override public void init() {
		RenderingRegistry.registerEntityRenderingHandler(Waechter.class, new RenderBiped(new ModelZombie(), 0.5f) {
			private final ResourceLocation bild = new ResourceLocation("beispiel", "textures/entity/waechter.png");
			@Override protected ResourceLocation getEntityTexture(Entity e) { return bild; }
		});
	}
}
```

```java forge/Erze.java
public class Erze implements IWorldGenerator {
	private final WorldGenerator rubin = new WorldGenMinable(Beispiel.erz, 5);
	@Override public void generate(Random r, int cx, int cz, World w, IChunkProvider g, IChunkProvider p) {
		if (w.provider.dimensionId == 0) for (int i = 0; i < 4; i++) rubin.generate(w, r, cx * 16 + r.nextInt(16), 4 + r.nextInt(28), cz * 16 + r.nextInt(16));
	}
}
```

```java forge/Ereignisse.java
public class Ereignisse {
	@SubscribeEvent public void schaden(LivingHurtEvent e) { if (e.source == DamageSource.fall && e.entityLiving instanceof EntityPlayer) e.ammount /= 2; } // heißt wirklich ammount
	@SubscribeEvent public void tick(TickEvent.PlayerTickEvent e) { if (e.phase == TickEvent.Phase.END && !e.player.worldObj.isRemote && e.player.ticksExisted % 100 == 0 && e.player.getHeldItem() != null && e.player.getHeldItem().getItem() == Beispiel.rubin) e.player.heal(1); }
}
```

```java forge/HeilBefehl.java
public class HeilBefehl extends CommandBase {
	@Override public String getCommandName() { return "heilen"; }
	@Override public String getCommandUsage(ICommandSender s) { return "/heilen"; }
	@Override public void processCommand(ICommandSender s, String[] a) { EntityPlayerMP p = getCommandSenderAsPlayer(s); p.setHealth(p.getMaxHealth()); s.addChatMessage(new ChatComponentText("Geheilt")); }
}
```
