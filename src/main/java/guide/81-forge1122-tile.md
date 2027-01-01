# Forge 1.12.2: TileEntity, Inventar, Oberfläche
für: forge
version: 1.12.2 (1.9 bis 1.12.2)
wörter: tileentity inventar container gui oberfläche menü slot ofen maschine kiste energie truhe behälter fenster strom
Der Block öffnet über `openGui` eine Oberfläche. Der `IGuiHandler` liefert auf dem Server den `Container`, im Client die `GuiContainer` dazu. Zahlen wie Fortschritt schickt der Container über `detectAndSendChanges`.

```java forge/SchmelzerBlock.java
import net.minecraft.block.state.BlockStateContainer;

public class SchmelzerBlock extends BlockContainer {
	public static final PropertyDirection RICHTUNG = BlockHorizontal.FACING;

	public SchmelzerBlock() { super(Material.ROCK); setDefaultState(blockState.getBaseState().withProperty(RICHTUNG, EnumFacing.NORTH)); }

	@Override protected BlockStateContainer createBlockState() { return new BlockStateContainer(this, RICHTUNG); }
	@Override public int getMetaFromState(IBlockState s) { return s.getValue(RICHTUNG).getHorizontalIndex(); } // höchstens 16 Zustände je Block
	@Override public IBlockState getStateFromMeta(int m) { return getDefaultState().withProperty(RICHTUNG, EnumFacing.byHorizontalIndex(m)); }
	@Override public IBlockState getStateForPlacement(World w, BlockPos p, EnumFacing seite, float x, float y, float z, int m, EntityLivingBase wer, EnumHand h) { return getDefaultState().withProperty(RICHTUNG, wer.getHorizontalFacing().getOpposite()); }

	@Override public TileEntity createNewTileEntity(World w, int m) { return new SchmelzerTile(); }
	@Override public EnumBlockRenderType getRenderType(IBlockState s) { return EnumBlockRenderType.MODEL; } // BlockContainer wäre sonst unsichtbar

	@Override public boolean onBlockActivated(World w, BlockPos p, IBlockState s, EntityPlayer wer, EnumHand h, EnumFacing seite, float x, float y, float z) {
		if (!w.isRemote) wer.openGui(Beispiel.instance, 0, w, p.getX(), p.getY(), p.getZ());
		return true;
	}
	@Override public void breakBlock(World w, BlockPos p, IBlockState s) {
		TileEntity t = w.getTileEntity(p);
		if (t instanceof SchmelzerTile) for (int i = 0; i < 2; i++) InventoryHelper.spawnItemStack(w, p.getX(), p.getY(), p.getZ(), ((SchmelzerTile) t).lager.getStackInSlot(i));
		super.breakBlock(w, p, s);
	}
}
```

```java forge/SchmelzerTile.java
import net.minecraft.util.ITickable;

public class SchmelzerTile extends TileEntity implements ITickable {
	public static final int DAUER = 100;
	int fortschritt;
	final ItemStackHandler lager = new ItemStackHandler(2) {
		@Override protected void onContentsChanged(int slot) { markDirty(); } // ohne das wird nicht gespeichert
	};

	@Override public void update() {
		if (world.isRemote) return;
		ItemStack ergebnis = FurnaceRecipes.instance().getSmeltingResult(lager.getStackInSlot(0));
		if (ergebnis.isEmpty() || !lager.insertItem(1, ergebnis.copy(), true).isEmpty()) { fortschritt = 0; return; }
		if (++fortschritt < DAUER) return;
		fortschritt = 0;
		lager.extractItem(0, 1, false);
		lager.insertItem(1, ergebnis.copy(), false);
	}

	@Override public NBTTagCompound writeToNBT(NBTTagCompound n) { n.setTag("lager", lager.serializeNBT()); n.setInteger("fortschritt", fortschritt); return super.writeToNBT(n); }
	@Override public void readFromNBT(NBTTagCompound n) { super.readFromNBT(n); lager.deserializeNBT(n.getCompoundTag("lager")); fortschritt = n.getInteger("fortschritt"); }

	/** Damit Trichter und Rohre anderer Mods herankommen. */
	@Override public boolean hasCapability(Capability<?> c, EnumFacing seite) { return c == CapabilityItemHandler.ITEM_HANDLER_CAPABILITY || super.hasCapability(c, seite); }
	@Override public <T> T getCapability(Capability<T> c, EnumFacing seite) { return c == CapabilityItemHandler.ITEM_HANDLER_CAPABILITY ? CapabilityItemHandler.ITEM_HANDLER_CAPABILITY.cast(lager) : super.getCapability(c, seite); }
	/** Beim Wechsel des Blockzustands behalten. */
	@Override public boolean shouldRefresh(World w, BlockPos p, IBlockState alt, IBlockState neu) { return alt.getBlock() != neu.getBlock(); }
}
```

```java forge/SchmelzerContainer.java
public class SchmelzerContainer extends Container {
	final SchmelzerTile tile;
	private int zuletzt = -1;

	public SchmelzerContainer(InventoryPlayer inv, SchmelzerTile tile) {
		this.tile = tile;
		addSlotToContainer(new SlotItemHandler(tile.lager, 0, 56, 35));
		addSlotToContainer(new SlotItemHandler(tile.lager, 1, 116, 35) { @Override public boolean isItemValid(ItemStack s) { return false; } });
		for (int z = 0; z < 3; z++) for (int s = 0; s < 9; s++) addSlotToContainer(new Slot(inv, s + z * 9 + 9, 8 + s * 18, 84 + z * 18));
		for (int s = 0; s < 9; s++) addSlotToContainer(new Slot(inv, s, 8 + s * 18, 142));
	}

	@Override public boolean canInteractWith(EntityPlayer p) { return tile.getWorld().getTileEntity(tile.getPos()) == tile && p.getDistanceSqToCenter(tile.getPos()) <= 64; }

	@Override public void detectAndSendChanges() {
		super.detectAndSendChanges();
		if (zuletzt != tile.fortschritt) for (IContainerListener l : listeners) l.sendWindowProperty(this, 0, tile.fortschritt);
		zuletzt = tile.fortschritt;
	}
	@SideOnly(Side.CLIENT) @Override public void updateProgressBar(int id, int wert) { tile.fortschritt = wert; }

	/** Umschalt-Klick. Fehlt diese Methode, friert das Spiel dabei ein. */
	@Override public ItemStack transferStackInSlot(EntityPlayer p, int i) {
		Slot slot = inventorySlots.get(i);
		if (slot == null || !slot.getHasStack()) return ItemStack.EMPTY;
		ItemStack s = slot.getStack(), alt = s.copy();
		if (i < 2 ? !mergeItemStack(s, 2, 38, true) : !mergeItemStack(s, 0, 1, false)) return ItemStack.EMPTY;
		if (s.isEmpty()) slot.putStack(ItemStack.EMPTY); else slot.onSlotChanged();
		return alt;
	}
}
```

```java forge/SchmelzerGui.java
import net.minecraft.client.resources.I18n;

@SideOnly(Side.CLIENT)
public class SchmelzerGui extends GuiContainer {
	private static final ResourceLocation BILD = new ResourceLocation("minecraft", "textures/gui/container/furnace.png");
	private final SchmelzerTile tile;

	public SchmelzerGui(InventoryPlayer inv, SchmelzerTile tile) { super(new SchmelzerContainer(inv, tile)); this.tile = tile; }

	@Override public void drawScreen(int mx, int my, float teil) { drawDefaultBackground(); super.drawScreen(mx, my, teil); renderHoveredToolTip(mx, my); }
	@Override protected void drawGuiContainerBackgroundLayer(float teil, int mx, int my) {
		GlStateManager.color(1, 1, 1, 1);
		mc.getTextureManager().bindTexture(BILD);
		drawTexturedModalRect(guiLeft, guiTop, 0, 0, xSize, ySize);
		drawTexturedModalRect(guiLeft + 79, guiTop + 34, 176, 14, 24 * tile.fortschritt / SchmelzerTile.DAUER, 17);
	}
	@Override protected void drawGuiContainerForegroundLayer(int mx, int my) { fontRenderer.drawString(I18n.format("tile.beispiel.schmelzer.name"), 8, 6, 0x404040); }
}
```

```java forge/Oberflaechen.java
public class Oberflaechen implements IGuiHandler {
	@Override public Object getServerGuiElement(int id, EntityPlayer p, World w, int x, int y, int z) { TileEntity t = w.getTileEntity(new BlockPos(x, y, z)); return t instanceof SchmelzerTile ? new SchmelzerContainer(p.inventory, (SchmelzerTile) t) : null; }
	@Override public Object getClientGuiElement(int id, EntityPlayer p, World w, int x, int y, int z) { TileEntity t = w.getTileEntity(new BlockPos(x, y, z)); return t instanceof SchmelzerTile ? new SchmelzerGui(p.inventory, (SchmelzerTile) t) : null; }
}
```

