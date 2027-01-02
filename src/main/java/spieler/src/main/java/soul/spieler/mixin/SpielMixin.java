package soul.spieler.mixin;

import net.minecraft.client.Minecraft;
import org.spongepowered.asm.mixin.Mixin;
import org.spongepowered.asm.mixin.injection.At;
import org.spongepowered.asm.mixin.injection.Inject;
import org.spongepowered.asm.mixin.injection.callback.CallbackInfo;
import soul.spieler.Spieler;

@Mixin(Minecraft.class)
abstract class SpielMixin {
	@Inject(method = "tick", at = @At("TAIL"))
	private void soul$tick(CallbackInfo ci) {
		Spieler.tick();
	}

	/** The game stops digging in every tick in which the mouse button is not held. While Soul digs, it must not. */
	@Inject(method = "continueAttack", at = @At("HEAD"), cancellable = true)
	private void soul$dig(boolean held, CallbackInfo ci) {
		if (Spieler.busy()) ci.cancel();
	}
}
