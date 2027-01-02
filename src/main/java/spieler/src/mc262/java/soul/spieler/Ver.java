package soul.spieler;

import com.mojang.blaze3d.platform.InputConstants;
import net.minecraft.client.Minecraft;
import net.minecraft.client.gui.screens.Screen;
import net.minecraft.client.player.LocalPlayer;
import net.minecraft.world.InteractionHand;

/** The few things that changed from one 26 to the next. This file is for 26.2. */
final class Ver {
	private Ver() {
	}

	static Screen screen(Minecraft mc) {
		return mc.gui.screen();
	}

	static void screen(Minecraft mc, Screen s) {
		mc.gui.setScreen(s);
	}

	static void swing(LocalPlayer p) {
		p.swing(InteractionHand.MAIN_HAND);
	}

	static boolean down(Minecraft mc, int key) {
		return InputConstants.isKeyDown(mc.getWindow(), key);
	}
}
