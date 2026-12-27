"""Where things lie. ANATOMY_WORK: folder with the source (src/ecorche, from github.com/Charleeh/ecorche) and with everything made on the way (out/). Nothing of it belongs into the repository; the result goes to assets/anatomy."""
import os
HERE = os.path.dirname(os.path.abspath(__file__)); ROOT = os.path.dirname(os.path.dirname(HERE)); A = os.environ.get('ANATOMY_WORK') or os.path.join(HERE, 'work')
