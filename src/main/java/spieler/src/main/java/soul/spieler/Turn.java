package soul.spieler;

import java.util.concurrent.Callable;

/** Lets a job be written as a simple list of steps, although the game only gives it a moment in each of its ticks. Game and job never run at the same time. */
final class Turn {
	static final class Stopped extends RuntimeException {
		Stopped(String why) {
			super(why, null, false, false);
		}
	}

	private final Object lock = new Object();
	private boolean working;
	private Thread worker;
	private Callable<?> call;
	private Object result;
	private Throwable error;
	private volatile String stop;
	private long since;

	boolean busy() {
		return worker != null;
	}

	void stop(String why) {
		if (stop == null) stop = why;
	}

	void start(Runnable job) {
		if (worker != null) throw new IllegalStateException("Es läuft schon etwas.");
		stop = null;
		worker = new Thread(() -> {
			synchronized (lock) {
				while (!working) hold();
			}
			try {
				job.run();
			} finally {
				synchronized (lock) {
					worker = null;
					working = false;
					lock.notifyAll();
				}
			}
		}, "Soul spielt");
		worker.setDaemon(true);
		worker.start();
	}

	private void hold() {
		try {
			lock.wait();
		} catch (InterruptedException e) {
			Thread.currentThread().interrupt();
		}
	}

	/** Called by the game once per tick. */
	void tick() {
		synchronized (lock) {
			if (worker == null) return;
			since = System.nanoTime();
			working = true;
			lock.notifyAll();
			while (working) {
				if (call == null) {
					hold();
					continue;
				}
				try {
					result = call.call();
					error = null;
				} catch (Throwable t) {
					error = t;
				}
				call = null;
				lock.notifyAll();
			}
		}
	}

	/** Called by the job: carry on in the next tick. */
	void next() {
		synchronized (lock) {
			working = false;
			lock.notifyAll();
			while (!working) hold();
		}
		if (stop != null) throw new Stopped(stop);
	}

	/** Called in long calculations: gives the game its time back. */
	void breathe() {
		if (System.nanoTime() - since > 12_000_000L) next();
	}

	/** Runs something in the game's own thread. */
	@SuppressWarnings("unchecked")
	<T> T on(Callable<T> what) {
		synchronized (lock) {
			if (Thread.currentThread() != worker) throw new IllegalStateException();
			call = what;
			lock.notifyAll();
			while (call != null) hold();
			if (error != null) throw new IllegalStateException(error);
			return (T) result;
		}
	}

	void run(Runnable what) {
		on(() -> {
			what.run();
			return null;
		});
	}
}
